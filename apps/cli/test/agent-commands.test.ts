import { afterEach, beforeEach, describe, expect, test } from "bun:test";
import {
  AskReport,
  aaError,
  CORRECTION_LABEL,
  err,
  fixedClock,
  MapReport,
  ModelEndpoint,
  ok,
} from "@aa/core";
import { throwingLlm } from "@aa/core/testing";
import {
  answerReply,
  completion,
  type Handler,
  MADE_UP_QUOTE,
  type MockModelServer,
  mockModelServer,
  status,
  syntheticModel,
} from "@aa/llm/testing";
import type { ProgramDeps } from "#src/program.ts";
import { contradictoryPolicyReply } from "./ask-support.ts";
import { auditTrail, jsonErrorCode, newWorld } from "./engagement-support.ts";
import { gapsReport, rulesWorld } from "./rules-support.ts";
import { runAa } from "./run-aa.ts";

/**
 * `aa map`, `aa gaps` with the model and `aa ask` (P5-T4) on the rules commands' synthetic
 * engagement, with the engagement's own model client calling the mock model server: every call
 * goes through `@aa/llm`'s checks and is audited, and every quote shown is a verified span.
 */
let server: MockModelServer;
beforeEach(() => {
  server = mockModelServer();
});
afterEach(() => server.stop());

const modelWorld = () => rulesWorld("--endpoint", server.baseUrl);
const answer = (count: number, faithful = true) =>
  server.script(...Array.from({ length: count }, () => syntheticModel(faithful)));

const actions = async (world: Awaited<ReturnType<typeof modelWorld>>) =>
  (await auditTrail(world.world, world.id)).map((entry) => entry.action);

describe("aa map", () => {
  test("records a cited proposal for each control asked, every call audited", async () => {
    const setup = await modelWorld();
    answer(2);
    const run = await setup.aa("map", "--control", "ISM-9001", "--control", "ISM-9002", "--json");
    expect(run.code).toBe(0);
    const report = MapReport.parse(JSON.parse(run.stdout));
    expect(report.proposals.map((p) => [p.ismId, p.status])).toEqual([
      ["ISM-9001", "proposed"],
      ["ISM-9002", "proposed"],
    ]);
    expect(report.proposals.some((p) => p.citations.length > 0)).toBe(true);
    for (const proposal of report.proposals) {
      expect(proposal.promptVersion as string).toBe("propose@2");
      // Every citation kept is a span the guards found, quoted from the chunk's own text.
      for (const span of proposal.citations) expect(span.quote).not.toBe(MADE_UP_QUOTE);
    }
    expect(report.engineRecord.at(-1)).toMatchObject({
      step: "Control proposals",
      engine: { kind: "model", model: "default", promptVersion: "propose@2" },
      status: "done",
    });
    const trail = await actions(setup);
    expect(trail.filter((a) => a === "model.called")).toHaveLength(server.requests.length);
    expect(trail.filter((a) => a === "agent.proposed")).toHaveLength(2);

    answer(1);
    const text = await setup.aa("map", "--control", "ISM-9001");
    expect(text.stdout).toContain("for the assessor to decide");
  }, 60_000);

  test("--parallel runs controls at once, in order; a value outside 1 to 16 is refused", async () => {
    const setup = await modelWorld();
    // Slow replies, so the two controls' calls overlap only if --parallel reached the client.
    const slow =
      (handler: Handler): Handler =>
      async (request) => {
        await Bun.sleep(150);
        return handler(request);
      };
    server.script(slow(syntheticModel(true)), slow(syntheticModel(true)));
    const run = await setup.aa(
      "map",
      "--control",
      "ISM-9001",
      "--control",
      "ISM-9002",
      "--parallel",
      "2",
      "--json",
    );
    expect(run.code).toBe(0);
    const report = MapReport.parse(JSON.parse(run.stdout));
    expect(report.proposals.map((p) => p.ismId)).toEqual(["ISM-9001", "ISM-9002"]);
    expect(server.peakConcurrency()).toBe(2);
    // Commander refuses a bad value before anything runs (in a child: it exits).
    for (const bad of ["0", "17", "two"]) {
      const refused = await runAa(["map", "--engagement", setup.id, "--parallel", bad]);
      expect(refused.code).toBe(1);
      expect(refused.stderr).toContain("expected a whole number from 1 to 16");
    }
  }, 60_000);

  test("exits with the model's error when every control's model call failed", async () => {
    const setup = await modelWorld();
    server.script(...Array.from({ length: 4 }, () => status(401)));
    const run = await setup.aa("map", "--control", "ISM-9001", "--control", "ISM-9002", "--json");
    expect(run.code).toBe(1);
    expect(JSON.parse(run.stdout)).toEqual({
      code: "USER_INVALID_ARGUMENT",
      message:
        "The model provider refused the API key (HTTP 401); check the key and its permissions",
    });
    expect((await actions(setup)).filter((a) => a === "agent.proposed")).toHaveLength(2);
  }, 60_000);

  test("refuses a control outside the engagement's scope before any model call", async () => {
    const setup = await modelWorld();
    const run = await setup.aa("map", "--control", "ISM-0001", "--json");
    expect(run.code).toBe(1);
    expect(jsonErrorCode(run)).toBe("USER_NOT_FOUND");
    expect(server.requests).toHaveLength(0);
  }, 60_000);

  test("a refused model provider stops it with exit 2 before the rules run", async () => {
    const setup = await modelWorld();
    const refused = aaError("SECURITY_HOSTED_PROVIDER_REFUSED", "Synthetic refusal");
    const chatModel: ProgramDeps["chatModel"] = async () => err(refused);
    const run = await setup.world.run(
      ["map", "--engagement", setup.id, "--control", "ISM-9001", "--json"],
      { chatModel },
    );
    expect(run.code).toBe(2);
    expect(jsonErrorCode(run)).toBe("SECURITY_HOSTED_PROVIDER_REFUSED");
    expect(await actions(setup)).not.toContain("rules.ran");
  }, 60_000);
});

describe("aa gaps with the model", () => {
  test("proposes, with citations, for the controls the top requests would resolve", async () => {
    const setup = await modelWorld();
    answer(2);
    const run = await setup.aa("gaps", "--limit", "2", "--as-of", "2026-12-01", "--json");
    expect(run.code).toBe(0);
    const report = gapsReport(run.stdout);
    expect(report.rulesOnly).toBe(false);
    const ranked = [...new Set(report.requests.flatMap((r) => r.ismIds))];
    expect(report.proposals?.map((p) => p.ismId)).toEqual(ranked.slice(0, 2));
    expect(report.engineRecord.at(-1)).toMatchObject({ step: "Gap proposals", status: "done" });
  }, 60_000);

  test("--rules-only runs with the model client stubbed to throw, and never makes it", async () => {
    const setup = await modelWorld();
    const llm = throwingLlm();
    let made = 0;
    const endpoint = ModelEndpoint.parse({
      provider: "llama-cpp",
      baseUrl: server.baseUrl,
      model: "synthetic-model",
      apiKey: { from: "none" },
    });
    const chatModel: ProgramDeps["chatModel"] = async () => {
      made += 1;
      return ok({ port: llm, endpoint });
    };
    const run = await setup.world.run(
      ["gaps", "--rules-only", "--engagement", setup.id, "--json"],
      { chatModel },
    );
    expect(run.code).toBe(0);
    const report = gapsReport(run.stdout);
    expect(report.rulesOnly).toBe(true);
    expect(report.proposals).toBeUndefined();
    expect([made, llm.calls(), server.requests.length]).toEqual([0, 0, 0]);
  }, 60_000);
});

describe("aa ask", () => {
  test("an explicit assessment cutoff overrides the date in the question and corrects an unsupported conclusion", async () => {
    const setup = await modelWorld();
    server.script(contradictoryPolicyReply, contradictoryPolicyReply);
    const result = await setup.aa(
      "ask",
      "Is access policy POL-001 current as of 2025-01-10?",
      "--as-of",
      "2026-12-21",
      "--json",
    );
    expect(result.code).toBe(0);
    const report = AskReport.parse(JSON.parse(result.stdout));
    // The model's words stay, with the code's correction marked beside them (#273, A3).
    expect(report).toMatchObject({ status: "answered", asOf: "2026-12-21" });
    expect(report.parts?.[0]?.correction).toContain("overdue as of 2026-12-21");
    const text = await setup.aa(
      "ask",
      "Is access policy POL-001 current?",
      "--as-of",
      "2026-12-21",
    );
    expect(text.stdout).toContain(`${CORRECTION_LABEL}: POL-001 version 1.0 is marked approved`);
    expect(text.stdout).toContain("Judged as of 2026-12-21.");
    expect(report.citations[0]?.file).toBe("evidence/policies/access.md");
  }, 60_000);

  test("judges at the engagement's assessment date, else today, and says which (A1)", async () => {
    const setup = await modelWorld();
    const clock = fixedClock("2026-12-22T12:00:00Z");
    const ask = async () => {
      answer(1);
      const args = ["ask", "When is the policy review due?", "--engagement", setup.id, "--json"];
      const run = await setup.world.run(args, { clock });
      const sent = server.requests.at(-1)?.body as {
        messages: { role: string; content: string }[];
      };
      const user = JSON.parse(sent.messages.find((m) => m.role === "user")?.content ?? "{}");
      return { report: AskReport.parse(JSON.parse(run.stdout)), asked: user.asOf };
    };
    expect(await ask()).toMatchObject({ report: { asOf: "2026-12-22" }, asked: "2026-12-22" });
    expect((await setup.aa("rules", "set", "--assessment-date", "2026-11-30")).code).toBe(0);
    expect(await ask()).toMatchObject({ report: { asOf: "2026-11-30" }, asked: "2026-11-30" });
  }, 60_000);

  test("reports an evidence gap or a redacted rejection in JSON", async () => {
    const setup = await modelWorld();
    const ask = () => setup.aa("ask", "When is the policy review due?", "--json");
    server.script(
      completion(
        JSON.stringify(answerReply(true, "Unshown synthetic words", [], { insufficient: true })),
      ),
    );
    const gap = await ask();
    expect(gap.code).toBe(0);
    expect(AskReport.parse(JSON.parse(gap.stdout))).toMatchObject({
      status: "insufficient-evidence",
      citations: [],
    });
    expect(gap.stdout).not.toContain("Unshown synthetic words");
    answer(2, false);
    const refused = await ask();
    expect(refused.code).toBe(0);
    expect(AskReport.parse(JSON.parse(refused.stdout))).toMatchObject({
      status: "unsupported",
      reasonCodes: ["invalid-quote"],
      citations: [],
    });
    expect(refused.stdout).not.toContain(MADE_UP_QUOTE);
  }, 60_000);

  test("answers with verified quotes and their files, or withholds an unverified answer", async () => {
    const setup = await modelWorld();
    answer(1);
    const asked = await setup.aa("ask", "When", "is", "the", "policy", "review", "due?", "--json");
    expect(asked.code).toBe(0);
    const report = AskReport.parse(JSON.parse(asked.stdout));
    // No embeddings model here: the answer says its search ran by keyword alone, and why (#269).
    expect(report).toMatchObject({
      status: "answered",
      promptVersion: "ask@4",
      keywordOnly: "not_configured",
    });
    expect(report.citations.length).toBeGreaterThan(0);
    expect(report.citations.map((c) => c.file)).toContain("evidence/policies/access.md");
    expect(report.citations[0]?.sourceLocation).toMatchObject({
      path: "evidence/policies/access.md",
      lineStart: expect.any(Number),
    });
    answer(1);
    const text = await setup.aa("ask", "When", "is", "the", "policy", "review", "due?");
    expect(text.stdout).toContain("The synthetic evidence answers the question.");
    expect(text.stdout).toContain('["evidence/policies/access.md", line');
    expect(text.stdout).toContain("Note: keyword search only, no embedding model configured");

    answer(2, false);
    const withheld = await setup.aa("ask", "When", "is", "the", "policy", "review", "due?");
    expect(withheld.code).toBe(0);
    expect(withheld.stdout).toContain("withheld");
    expect(withheld.stdout).not.toContain("The synthetic evidence answers");

    const trail = await actions(setup);
    expect(trail.filter((a) => a === "model.called")).toHaveLength(4);
  }, 60_000);

  test("a failed model call is a failed answer with its reason, and exits with its code", async () => {
    const setup = await modelWorld();
    server.script(status(401), status(401));
    const asked = await setup.aa("ask", "When", "is", "the", "policy", "review", "due?", "--json");
    expect(asked.code).toBe(1);
    const report = AskReport.parse(JSON.parse(asked.stdout));
    expect(report).toMatchObject({ status: "failed", error: { code: "USER_INVALID_ARGUMENT" } });
    const text = await setup.aa("ask", "When", "is", "the", "policy", "review", "due?");
    expect(text.code).toBe(1);
    expect(text.stdout).toContain("The model provider refused the API key (HTTP 401)");
  }, 60_000);

  test("asks nothing of the model when no evidence matches, and refuses an empty question", async () => {
    const setup = await modelWorld();
    const none = await setup.aa("ask", "Zyzzogeton", "quuxwibble?", "--json");
    expect(none.code).toBe(0);
    expect(AskReport.parse(JSON.parse(none.stdout)).status).toBe("no-evidence");
    expect(server.requests).toHaveLength(0);
    const empty = await setup.aa("ask", " ", "--json");
    expect(empty.code).toBe(1);
    expect(jsonErrorCode(empty)).toBe("USER_INVALID_ARGUMENT");
  }, 60_000);

  test("says the engagement holds no evidence yet, and asks nothing of the model", async () => {
    const world = await newWorld();
    const { engagementId } = await world.init("--endpoint", server.baseUrl);
    const asked = (...extra: string[]) =>
      world.run(["ask", "hello", "--engagement", engagementId, ...extra]);
    const json = await asked("--json");
    expect(json.code).toBe(0);
    const report = AskReport.parse(JSON.parse(json.stdout));
    expect(report).toMatchObject({ status: "no-files", spans: 0 });
    const text = await asked();
    expect(text.stdout).toContain("The engagement holds no evidence yet");
    expect(server.requests).toHaveLength(0);
  }, 60_000);
});

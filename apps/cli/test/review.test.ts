import { afterEach, beforeEach, describe, expect, test } from "bun:test";
import {
  type ControlDetails,
  type Decision,
  MemoryListReport,
  type Result,
  type TimerPort,
} from "@aa/core";
import { type MockModelServer, mockModelServer, syntheticModel } from "@aa/llm/testing";
import type { DecisionRequest, ReviewItem, ReviewScreenProps } from "@aa/ui";
import type { ReviewTerminal } from "#src/review/run.ts";
import { auditTrail, jsonErrorCode, scriptedPrompter } from "./engagement-support.ts";
import { rulesWorld } from "./rules-support.ts";

/**
 * `aa review` (P5-T5; FR-30, FR-31) on the rules commands' synthetic engagement, proposals made
 * by `aa map` with the mock model server. The Ink screen is replaced by a script of the
 * assessor's actions, which go through the same `onDecide` the screen calls; the screen itself
 * is tested in `@aa/ui`.
 */
let server: MockModelServer;
beforeEach(() => {
  server = mockModelServer();
});
afterEach(() => server.stop());

type Script = (props: ReviewScreenProps) => Promise<void>;

/** A terminal that runs `script` in place of the screen and keeps what it was shown. */
function scriptedTerminal(script: Script = async () => {}, interactive = true) {
  const shown: ReviewScreenProps[] = [];
  const terminal: ReviewTerminal = {
    interactive,
    show: async (props) => {
      shown.push(props);
      await script(props);
    },
  };
  return { terminal, shown };
}

const item = (props: ReviewScreenProps | undefined, ismId: string): ReviewItem | undefined =>
  props?.items.find((i) => i.control.ismId === ismId);

async function mapped() {
  const setup = await rulesWorld("--endpoint", server.baseUrl);
  server.script(syntheticModel(), syntheticModel());
  const map = await setup.aa("map", "--control", "ISM-9001", "--control", "ISM-9002", "--json");
  expect(map.code).toBe(0);
  const review = (terminal: ReviewTerminal, ...args: string[]) =>
    setup.world.run(["review", "--engagement", setup.id, ...args], { reviewTerminal: terminal });
  return { ...setup, review };
}

describe("aa review", () => {
  test("every accept, edit and reject becomes a decision and a memory item, audited", async () => {
    const setup = await mapped();
    const results: Result<Decision>[] = [];
    const decide = (props: ReviewScreenProps, request: DecisionRequest) =>
      props.onDecide(request).then((r) => results.push(r));
    const { terminal, shown } = scriptedTerminal(async (props) => {
      const first = item(props, "ISM-9001")?.proposal;
      const second = item(props, "ISM-9002")?.proposal;
      await decide(props, { ismId: "ISM-9001", proposalId: first?.id, action: "accept" });
      await decide(props, {
        ismId: "ISM-9002",
        proposalId: second?.id,
        action: "reject",
        outcome: "No visibility",
        reason: "The policy is out of date",
      });
      await decide(props, {
        ismId: "ISM-9003",
        action: "edit",
        outcome: "Not implemented",
        reason: "Synthetic: no evidence of the control",
      });
      // Refused: a reject must say why. Nothing is recorded for it.
      await decide(props, {
        ismId: "ISM-9001",
        proposalId: first?.id,
        action: "reject",
        outcome: "Ineffective",
      });
    });
    const run = await setup.review(terminal, "--assessor", "Synthetic Assessor");
    expect(run.code).toBe(0);
    expect(run.stdout).toMatch(/^Recorded 3 decisions on \d+ controls in scope\.\n$/);

    const props = shown[0];
    expect(props?.color).toBe(true);
    expect(props?.title).toBe(setup.id);
    expect(item(props, "ISM-9001")?.proposal?.status).toBe("proposed");
    expect(item(props, "ISM-9001")?.decision).toBeUndefined();
    // The evidence pane gets the cited chunk's text and the verified span within it.
    const cited = props?.items.find((i) => (i.proposal?.citations.length ?? 0) > 0);
    const [evidence] = cited?.evidence ?? [];
    const span = evidence?.spans[0];
    expect(evidence?.file).toContain("access.md");
    expect(span && evidence?.text.slice(span.start, span.end)).toBe(
      cited?.proposal?.citations[0]?.quote,
    );
    expect(item(props, "ISM-9003")?.proposal).toBeUndefined();

    expect(results.map((r) => r.ok)).toEqual([true, true, true, false]);
    expect(
      results.flatMap((r) => (r.ok ? [[r.value.ismId, r.value.action, r.value.outcome]] : [])),
    ).toEqual([
      ["ISM-9001", "accept", "Effective"],
      ["ISM-9002", "reject", "No visibility"],
      ["ISM-9003", "edit", "Not implemented"],
    ]);

    const memory = await setup.aa("memory", "list", "--kind", "decision", "--json");
    const items = MemoryListReport.parse(JSON.parse(memory.stdout)).items;
    expect(items.map((i) => i.ismIds)).toEqual([["ISM-9001"], ["ISM-9002"], ["ISM-9003"]]);
    expect(items[1]?.text).toContain("The policy is out of date");

    const trail = await auditTrail(setup.world, setup.id);
    const recorded = trail.filter((e) => e.action === "decision.recorded");
    expect(recorded).toHaveLength(3);
    expect(recorded.every((e) => e.actor === "assessor")).toBe(true);
  }, 60_000);

  test("details are recorded, audited by field name only, and shown next time (#172)", async () => {
    const setup = await mapped();
    const results: Result<ControlDetails>[] = [];
    const record = scriptedTerminal(async (props) => {
      results.push(
        await props.onDetails({
          ismId: "ISM-9001",
          implementation: "Synthetic: MFA on every remote login",
          responsibility: "Shared",
          provider: "Synthetic Cloud",
          methods: ["Examine", "Test"],
        }),
        // Refused: a provider named for the organisation's own control.
        await props.onDetails({
          ismId: "ISM-9002",
          responsibility: "Organisation",
          provider: "Synthetic Cloud",
          methods: [],
        }),
        // Refused: not a control in the queue.
        await props.onDetails({ ismId: "ISM-0001", methods: [] }),
      );
    });
    expect((await setup.review(record.terminal, "--assessor", "Synthetic Assessor")).code).toBe(0);
    expect(results.map((r) => (r.ok ? "ok" : r.error.code))).toEqual([
      "ok",
      "USER_INVALID_ARGUMENT",
      "USER_NOT_FOUND",
    ]);

    const look = scriptedTerminal();
    expect((await setup.review(look.terminal, "--assessor", "Synthetic Assessor")).code).toBe(0);
    expect(item(look.shown[0], "ISM-9001")?.details).toMatchObject({
      implementation: "Synthetic: MFA on every remote login",
      responsibility: "Shared",
      provider: "Synthetic Cloud",
      methods: ["Examine", "Test"],
      assessor: "Synthetic Assessor",
    });
    const trail = await auditTrail(setup.world, setup.id);
    const recorded = trail.filter((e) => e.action === "control.details_recorded");
    expect(recorded.map((e) => [e.actor, e.payload])).toEqual([
      [
        "assessor",
        {
          detailsId: expect.any(String),
          ismId: "ISM-9001",
          fields: ["implementation", "responsibility", "provider", "methods"],
        },
      ],
    ]);
    expect(JSON.stringify(recorded)).not.toContain("MFA");
  }, 60_000);

  test("a decision stands when a later proposal comes; the screen gets both (FR-31)", async () => {
    const setup = await mapped();
    const accept = scriptedTerminal(async (props) => {
      const proposal = item(props, "ISM-9001")?.proposal;
      await props.onDecide({ ismId: "ISM-9001", proposalId: proposal?.id, action: "accept" });
    });
    expect((await setup.review(accept.terminal, "--assessor", "Synthetic Assessor")).code).toBe(0);
    server.script(syntheticModel());
    expect((await setup.aa("map", "--control", "ISM-9001", "--json")).code).toBe(0);

    const look = scriptedTerminal();
    const run = await setup.review(look.terminal, "--assessor", "Synthetic Assessor");
    expect(run.stdout).toMatch(/^Recorded 0 decisions/);
    const after = item(look.shown[0], "ISM-9001");
    const before = item(accept.shown[0], "ISM-9001");
    expect(after?.decision).toMatchObject({ action: "accept", assessor: "Synthetic Assessor" });
    expect(after?.decision?.proposalId).toBe(before?.proposal?.id);
    expect(after?.proposal?.id).not.toBe(before?.proposal?.id);
  }, 60_000);

  test("asks for the assessor's name at the terminal when --assessor is not given", async () => {
    const setup = await mapped();
    const { terminal, shown } = scriptedTerminal();
    const prompter = scriptedPrompter(["Synthetic Assessor"]);
    const run = await setup.world.run(["review", "--engagement", setup.id], {
      reviewTerminal: terminal,
      prompter,
    });
    expect(run.code).toBe(0);
    expect(prompter.asked).toEqual(["Your name, recorded with each decision"]);
    expect(shown).toHaveLength(1);
  }, 60_000);

  test("NO_COLOR turns colour off", async () => {
    const setup = await mapped();
    const { terminal, shown } = scriptedTerminal();
    const run = await setup.world.run(
      ["review", "--engagement", setup.id, "--assessor", "Synthetic Assessor"],
      { reviewTerminal: terminal, env: { ...setup.world.env, NO_COLOR: "1" } },
    );
    expect(run.code).toBe(0);
    expect(shown[0]?.color).toBe(false);
  }, 60_000);

  test("refuses --json, a redirected terminal and a bad name with exit 1, before unlocking", async () => {
    const setup = await mapped();
    const { terminal, shown } = scriptedTerminal();
    const json = await setup.review(terminal, "--assessor", "Synthetic Assessor", "--json");
    expect(json.code).toBe(1);
    expect(jsonErrorCode(json)).toBe("USER_INVALID_ARGUMENT");

    const piped = scriptedTerminal(async () => {}, false);
    const redirected = await setup.review(piped.terminal, "--assessor", "Synthetic Assessor");
    expect(redirected.code).toBe(1);
    expect(redirected.stderr).toContain("needs a terminal");

    const unnamed = await setup.review(terminal);
    expect(unnamed.code).toBe(1);
    const badName = await setup.review(terminal, "--assessor", "two\nlines");
    expect(badName.code).toBe(1);
    expect(badName.stderr).toContain("assessor's name");
    expect([...shown, ...piped.shown]).toHaveLength(0);

    const trail = await auditTrail(setup.world, setup.id);
    expect(trail.filter((e) => e.action === "decision.recorded")).toHaveLength(0);
  }, 60_000);

  test("the idle lock records the lock, drops the keys and closes the screen (P6-T4)", async () => {
    const setup = await mapped();
    const armed: { ms: number; run: () => void }[] = [];
    const timer: TimerPort = {
      after: (ms, run) => {
        const entry = { ms, run };
        armed.push(entry);
        return () => void armed.splice(armed.indexOf(entry), 1);
      },
    };
    const { terminal } = scriptedTerminal(async (props) => {
      const proposal = item(props, "ISM-9001")?.proposal;
      await props.onDecide({ ismId: "ISM-9001", proposalId: proposal?.id, action: "accept" });
      props.onActivity?.();
      // One timer is armed at a time; the decision and the key each started the wait again.
      expect(armed.map((a) => a.ms)).toEqual([15 * 60_000]);
      armed[0]?.run();
      await new Promise((closed) => props.locked?.addEventListener("abort", closed));
      const after = await props.onDecide({
        ismId: "ISM-9002",
        action: "edit",
        outcome: "Effective",
      });
      expect(after.ok).toBe(false);
    });
    const run = await setup.world.run(
      ["review", "--engagement", setup.id, "--assessor", "Synthetic Assessor"],
      { reviewTerminal: terminal, timer },
    );
    expect(run.code).toBe(0);
    expect(run.stdout).toContain("locked after 15 minutes without a key");
    const trail = await auditTrail(setup.world, setup.id);
    expect(trail.filter((e) => e.action === "decision.recorded")).toHaveLength(1);
    // The review session's lock is the idle one: the exit after it recorded nothing more, and the
    // refused decision after the lock recorded nothing at all.
    expect(trail.slice(-4).map((e) => [e.action, e.payload])).toEqual([
      ["decision.recorded", expect.objectContaining({ ismId: "ISM-9001" })],
      ["memory.added", expect.objectContaining({ kind: "decision" })],
      ["engagement.locked", expect.objectContaining({ reason: "idle" })],
      ["engagement.unlocked", { via: "keychain" }],
    ]);
  }, 60_000);

  test("a bad AA_IDLE_LOCK_MINUTES is refused before the engagement is unlocked", async () => {
    const setup = await mapped();
    const { terminal, shown } = scriptedTerminal();
    const run = await setup.world.run(
      ["review", "--engagement", setup.id, "--assessor", "Synthetic Assessor"],
      { reviewTerminal: terminal, env: { ...setup.world.env, AA_IDLE_LOCK_MINUTES: "0" } },
    );
    expect(run.code).toBe(1);
    expect(run.stderr).toContain("AA_IDLE_LOCK_MINUTES");
    expect(shown).toHaveLength(0);
  }, 60_000);
});

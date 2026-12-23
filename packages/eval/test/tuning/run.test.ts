import { afterEach, describe, expect, test } from "bun:test";
import { PROPOSE_PROMPTS, type VersionedPrompt } from "@aa/agent";
import { normaliseQuote, PromptVersion, TIER_DEFAULTS, TuningResult } from "@aa/core";
import {
  completion,
  localEndpoint,
  type MockModelServer,
  mockModelServer,
  status,
} from "@aa/llm/testing";
import { errorCode, unwrap } from "@aa/store/testing";
import { readLabels } from "#src/labels.ts";
import { tuningMarkdown } from "#src/markdown/tuning.ts";
import { runTuning } from "#src/tuning/run.ts";
import { entry, matrixOf, type ShownSpan, shownIn } from "../matrix/support.ts";
import { LABELS_DIR } from "../support/pack/fixtures.ts";

/**
 * P5-T6: the tuning loop runs every prompt version over every model on the synthetic pack, offline
 * against the mock server, and picks each tier's default from what it recorded.
 */

const labels = unwrap(await readLabels(LABELS_DIR));
const byId = new Map(labels.controls.map((control) => [control.ismId as string, control]));

/** A second prompt version, only for this test: the mock model answers well when it sees it. */
/** The first shipped proposal prompt (propose@1), which the stand-in model answers carelessly. */
const PROPOSE_V1 = PROPOSE_PROMPTS[0] as VersionedPrompt;
const CAREFUL: VersionedPrompt = {
  version: PromptVersion.parse("propose@2"),
  text: `${PROPOSE_V1.text}\nCAREFUL`,
};

/** The labelled answer where a shown span holds the labelled quote; else No visibility. */
function labelledAnswer(ismId: string, evidence: readonly ShownSpan[]): string {
  const label = byId.get(ismId);
  for (const quote of label?.evidence ?? []) {
    const span = evidence.find(
      (s) => s.file === quote.path && normaliseQuote(s.text).includes(normaliseQuote(quote.quote)),
    );
    if (label !== undefined && span !== undefined) {
      return JSON.stringify({
        outcome: label.outcome,
        evidenceQuality: label.quality ?? "Poor",
        rationale: "The labelled evidence is in the cited span.",
        citations: [{ chunkId: span.spanId, quote: quote.quote }],
      });
    }
  }
  return JSON.stringify({
    outcome: "No visibility",
    evidenceQuality: "Poor",
    rationale: "No evidence for this control was found.",
    citations: [],
  });
}

/** Careless answers: Effective on the first span, whatever it says. */
function careless(evidence: readonly ShownSpan[]): string {
  const span = evidence[0];
  return JSON.stringify({
    outcome: span === undefined ? "No visibility" : "Effective",
    evidenceQuality: "Poor",
    rationale: "Assumed to operate.",
    citations: span === undefined ? [] : [{ chunkId: span.spanId, quote: span.text.slice(0, 40) }],
  });
}

let server: MockModelServer;
afterEach(() => server?.stop());

function startModel() {
  server = mockModelServer();
  const handler = async (request: Request) => {
    const body = (await request.json()) as { messages: { role: string; content: string }[] };
    const system = body.messages.find((m) => m.role === "system")?.content ?? "";
    const shown = shownIn(body);
    const reply = system.endsWith("CAREFUL")
      ? labelledAnswer(shown.control.ismId, shown.evidence)
      : careless(shown.evidence);
    return completion(reply)(request);
  };
  server.script(...Array.from({ length: 400 }, () => handler));
  return localEndpoint(server.baseUrl);
}

describe("runTuning", () => {
  test("every prompt version runs on every entry; the tier's default is the cell that qualifies", async () => {
    const local = startModel();
    const matrix = matrixOf(
      false,
      entry("laptop", local),
      entry("gpu-server", local, { tier: "gpu-server" }),
    );
    const result = unwrap(
      await runTuning({ matrix, prompts: [PROPOSE_V1, CAREFUL], controls: "all", env: {} }),
    );
    TuningResult.parse(result);
    expect(result.dryRun).toBe(false);
    expect(result.controls).toHaveLength(labels.controls.length);
    expect(result.cells.map((c) => [c.label, c.prompt])).toEqual([
      ["laptop", "propose@1"],
      ["gpu-server", "propose@1"],
      ["laptop", "propose@2"],
      ["gpu-server", "propose@2"],
    ]);
    const [carelessCell, , carefulCell] = result.cells;
    expect(carelessCell?.metrics["false-effective"]).toBeGreaterThan(0.5);
    expect(carefulCell?.metrics["false-effective"]).toBe(0);
    expect(carefulCell?.metrics["citation-precision"]).toBe(1);
    expect(carefulCell?.metrics).not.toHaveProperty("time-p50-ms");

    const laptop = result.picks.find((p) => p.tier === "laptop");
    expect(laptop?.default).toMatchObject({
      mode: "model",
      model: "synthetic-model",
      prompt: "propose@2",
      status: "recorded",
      recorded: { falseEffective: 0, citationPrecision: 1 },
    });
    expect(laptop?.considered.map((c) => ({ ...c, prompt: c.prompt as string }))).toEqual([
      {
        label: "laptop",
        prompt: "propose@1",
        reasons: ["false-effective-over-target", "gap-recall-under-target"],
      },
      { label: "laptop", prompt: "propose@2", reasons: [] },
    ]);
    const untouched = result.picks.filter((p) => p.tier === "weak-laptop" || p.tier === "hosted");
    expect(untouched.map((p) => p.default)).toEqual(
      TIER_DEFAULTS.filter((d) => d.tier === "weak-laptop" || d.tier === "hosted"),
    );
    const markdown = tuningMarkdown(result);
    expect(markdown).toContain("# Tuning: 4 runs on");
    expect(markdown).toContain("laptop propose@1: false-effective-over-target");
    expect(markdown).not.toContain("Dry run");
  }, 60_000);

  test("an entry whose every model call failed is an error with the first reason", async () => {
    server = mockModelServer();
    server.script(...Array.from({ length: 40 }, () => status(404)));
    const matrix = matrixOf(false, entry("laptop", localEndpoint(server.baseUrl)));
    const failed = await runTuning({ matrix, prompts: [PROPOSE_V1], env: {} });
    expect(failed.ok ? undefined : failed.error).toEqual({
      code: "USER_NOT_FOUND",
      message:
        "Every control failed for laptop; the first reason: The model provider does not serve this model or path (HTTP 404); check the model name",
    });
  });

  test("no prompt version is refused", async () => {
    const matrix = matrixOf(false, entry("laptop", localEndpoint("http://127.0.0.1:9/v1")));
    const refused = await runTuning({ matrix, prompts: [], dryRun: true, env: {} });
    expect(errorCode(refused)).toBe("USER_INVALID_ARGUMENT");
  });
});

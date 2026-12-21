import { expect, test } from "bun:test";
import {
  AnswerDraft,
  ChunkId,
  EvidenceFileId,
  type LlmPort,
  ok,
  type StructuredChatRequest,
} from "@aa/core";
import { throwingLlm } from "@aa/core/testing";
import { answerMetrics } from "#src/metrics/answers.ts";
import { runAnswerEvaluation } from "#src/runner/ask.ts";

test("the Ask smoke comparison measures retrieval and factual correctness independently", async () => {
  const text = "Status: Approved\nNext review due: 2025-10-01";
  const chunk = { id: ChunkId.generate(), fileId: EvidenceFileId.generate(), text, tokens: 12 };
  const path = "policies/synthetic-logging.md";
  const label = {
    question: "Is the policy current as of 2026-01-01?",
    evidence: [{ path, quote: text }],
    expectedFacts: ["2025-10-01, overdue as of 2026-01-01"],
  };
  const wrong = {
    answer: "The policy is current.",
    citations: [{ chunkId: chunk.id, quote: text }],
  };
  const legacy = answerMetrics([
    { label, result: { status: "answered", answer: wrong.answer, citations: label.evidence } },
  ]);
  expect(legacy.citationPrecision.value).toBe(1);
  expect(legacy.factualCorrectness.value).toBe(0);
  const chat = (async ({ context }: StructuredChatRequest<AnswerDraft>) =>
    ok({
      output: AnswerDraft.parse(
        context?.promptVersion === "ask@1"
          ? wrong
          : { ...wrong, claims: [{ citation: 0, reviewState: "not-due" }] },
      ),
    })) as LlmPort["chat"];
  const evaluated = await runAnswerEvaluation(
    {
      model: "synthetic",
      llm: { ...throwingLlm(), chat },
      sources: {
        evidence: {
          chunk: async () => ok(chunk),
          before: async () => ok(null),
          kindOf: () => undefined,
        },
        files: [{ id: chunk.fileId, originalPath: path }],
        search: async () => ok([{ chunk, score: 1, spans: [] }]),
      },
    },
    [label],
  );
  expect(evaluated).toMatchObject({
    ok: true,
    value: [
      {
        prompt: "ask@1",
        metrics: {
          retrievalRecall: { value: 1 },
          factualCorrectness: { value: 0 },
          guardRejections: 1,
        },
      },
      {
        prompt: "ask@2",
        metrics: {
          retrievalRecall: { value: 1 },
          factualCorrectness: { value: 1 },
          groundedAnswers: 1,
        },
      },
    ],
  });
});

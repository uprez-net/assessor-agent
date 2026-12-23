import { describe, expect, test } from "bun:test";
import { ChunkId } from "@aa/core";
import {
  type AnswerResult,
  answerCitations,
  answerMetrics,
  type LabelledQuestion,
} from "#src/index.ts";

/** Synthetic questions and quotes only (guardrail 6). */
const retention: LabelledQuestion = {
  question: "How long are logs kept?",
  evidence: [
    { path: "policies/logging.md", quote: "Logs are kept for seven years." },
    { path: "registers/systems.csv", quote: "SIEM retention 7 years" },
  ],
};
const mfa: LabelledQuestion = {
  question: "Do administrators use multi-factor authentication?",
  evidence: [{ path: "policies/access.md", quote: "Administrators sign in with a security key." }],
};
const unanswerable: LabelledQuestion = { question: "Who audits the canteen?", evidence: [] };

const answered = (citations: AnswerResult["citations"]): AnswerResult => ({
  status: "answered",
  citations,
});

describe("answer scoring", () => {
  test("scores citation precision and recall over shown answers, and the withheld rate", () => {
    const metrics = answerMetrics([
      {
        label: retention,
        result: answered([
          { path: "policies/logging.md", quote: "Logs are kept for seven years." },
          { path: "policies/logging.md", quote: "Logs are reviewed weekly by the team." },
        ]),
      },
      { label: mfa, result: { status: "unsupported", citations: [], retrieved: mfa.evidence } },
      { label: unanswerable, result: { status: "no-evidence", citations: [] } },
    ]);
    expect(metrics.citationPrecision).toEqual({ hits: 1, total: 2, value: 0.5 });
    expect(metrics.citationRecall).toEqual({ hits: 1, total: 3, value: 0.333333 });
    expect(metrics.retrievalRecall).toEqual({ hits: 1, total: 3, value: 0.333333 });
    // Only the two questions that reached the model count for the withheld rate.
    expect(metrics.withheld).toEqual({ hits: 1, total: 2, value: 0.5 });
  });

  test("a partial answer is scored on the parts shown, beside a withheld one", () => {
    const facts = { ...mfa, expectedFacts: ["security key"] };
    const metrics = answerMetrics([
      {
        label: facts,
        result: {
          status: "partial",
          citations: mfa.evidence,
          answer: "Administrators sign in with a security key.",
          reasonCodes: ["invalid-quote"],
        },
      },
      { label: mfa, result: { status: "unsupported", citations: [] } },
    ]);
    expect(metrics.partial).toEqual({ hits: 1, total: 2, value: 0.5 });
    expect(metrics.withheld).toEqual({ hits: 1, total: 2, value: 0.5 });
    expect(metrics.citationPrecision).toEqual({ hits: 1, total: 1, value: 1 });
    expect(metrics.citationRecall).toEqual({ hits: 1, total: 2, value: 0.5 });
    expect(metrics.factualCorrectness).toEqual({ hits: 1, total: 1, value: 1 });
    expect(metrics.groundedAnswers).toBe(1);
  });

  test("gives no value where nothing was cited or asked", () => {
    const metrics = answerMetrics([{ label: unanswerable, result: undefined }]);
    expect(metrics).toEqual({
      citationPrecision: { hits: 0, total: 0, value: null },
      citationRecall: { hits: 0, total: 0, value: null },
      retrievalRecall: { hits: 0, total: 0, value: null },
      factualCorrectness: { hits: 0, total: 0, value: null },
      partial: { hits: 0, total: 0, value: null },
      retrievalMisses: 0,
      guardRejections: 0,
      providerFailures: 0,
      groundedAnswers: 0,
      insufficientEvidence: 0,
      reasons: {},
      withheld: { hits: 0, total: 0, value: null },
    });
  });

  test("separates an evidence gap, a guard rejection, provider failure and grounded answer", () => {
    const metrics = answerMetrics([
      { label: mfa, result: { status: "insufficient-evidence", citations: [], retrieved: [] } },
      {
        label: mfa,
        result: {
          status: "unsupported",
          citations: [],
          retrieved: mfa.evidence,
          reasonCodes: ["invalid-quote", "screened-evidence"],
        },
      },
      { label: mfa, result: { status: "failed", citations: [], retrieved: mfa.evidence } },
      { label: mfa, result: { ...answered(mfa.evidence), retrieved: mfa.evidence } },
    ]);
    expect(metrics).toMatchObject({
      retrievalMisses: 1,
      guardRejections: 1,
      providerFailures: 1,
      groundedAnswers: 1,
      insufficientEvidence: 1,
      reasons: { "invalid-quote": 1, "screened-evidence": 1 },
    });
  });

  test("reads an answer's verified citations as path and quote", () => {
    const span = {
      chunkId: ChunkId.generate(),
      start: 0,
      end: 29,
      quote: "Logs are kept for seven years",
    };
    expect(answerCitations([{ span, file: "policies/logging.md" }])).toEqual([
      { path: "policies/logging.md", quote: "Logs are kept for seven years" },
    ]);
  });
});

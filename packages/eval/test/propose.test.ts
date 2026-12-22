import { describe, expect, test } from "bun:test";
import {
  type ChatRequest,
  type Chunk,
  ChunkId,
  EvidenceFileId,
  type LlmMessage,
  type LlmPort,
  ok,
  type ProposalDraft,
} from "@aa/core";
import type { GuardEvidence } from "@aa/guards";
import { type ProposalStep, proposeControl } from "#src/index.ts";
import { type StubAnswer, stubModel, stubPrompt } from "./smoke/stub-model.ts";

const chunk: Chunk = {
  id: ChunkId.generate(),
  fileId: EvidenceFileId.generate(),
  text: "Sessions lock after 15 minutes of inactivity on every workstation.",
  tokens: 12,
};

const evidence: GuardEvidence = {
  chunk: async (id) => ok(id === chunk.id ? chunk : null),
  before: async () => ok(null),
  after: async () => ok(null),
  kindOf: () => undefined,
};

const ISM = "ISM-0428";
const good: ProposalDraft = {
  outcome: "Effective",
  evidenceQuality: "Good",
  rationale: "The configuration locks sessions after 15 minutes.",
  citations: [{ chunkId: chunk.id, quote: "Sessions lock after 15 minutes of inactivity" }],
};
const madeUp: ProposalDraft = {
  ...good,
  citations: [...good.citations, { chunkId: "no-such-chunk", quote: "A quote of nothing." }],
};

/** The stub model for `answer`, recording the messages of every request. */
function recorded(answer: StubAnswer | undefined) {
  const model = stubModel(new Map(answer === undefined ? [] : [[ISM, answer]]));
  const requests: (readonly LlmMessage[])[] = [];
  const llm = {
    ...model,
    chat: ((request: ChatRequest) => {
      requests.push(request.messages);
      return model.chat(request);
    }) as LlmPort["chat"],
  };
  const step: ProposalStep = {
    llm,
    evidence,
    pathOf: (id) => (id === chunk.id ? "configs/hosts/ws-004.txt" : undefined),
  };
  return { step, requests };
}

const propose = (step: ProposalStep) => proposeControl(step, ISM, stubPrompt(ISM, "Session lock"));

describe("proposeControl", () => {
  test("a draft that passes every guard is proposed, its citations named by pack path", async () => {
    const { step, requests } = recorded({ draft: good });
    const result = await propose(step);
    expect(result).toMatchObject({
      ismId: ISM,
      status: "proposed",
      outcome: "Effective",
      quality: "Good",
      citations: [{ path: "configs/hosts/ws-004.txt", quote: good.citations[0]?.quote }],
    });
    expect(result.guards.every((g) => g.attempt === 1 && g.passed)).toBe(true);
    expect(requests).toHaveLength(1);
  });

  test("a failing first draft is retried once with the guards' messages", async () => {
    const { step, requests } = recorded({ draft: good, firstDraft: madeUp });
    const result = await propose(step);
    expect(result.status).toBe("proposed");
    expect(result.guards.filter((g) => !g.passed)).toMatchObject([
      { guard: "citation-exists", attempt: 1, passed: false },
    ]);
    expect(result.guards.filter((g) => g.attempt === 2).every((g) => g.passed)).toBe(true);
    expect(result.unresolvedCitations).toBeUndefined();
    const feedback = requests[1]?.at(-1);
    expect(feedback?.role).toBe("user");
    expect(feedback?.content).toContain("\ncitation-exists: Citation 2");
  });

  test("a draft that fails again is left for the assessor, its unfindable citation counted apart (#144)", async () => {
    const { step } = recorded({ draft: madeUp });
    const result = await propose(step);
    expect(result.status).toBe("needs-assessor");
    expect(result.outcome).toBe("Effective");
    expect(result.citations.map((c) => c.path)).toEqual(["configs/hosts/ws-004.txt"]);
    expect(result.unresolvedCitations).toBe(1);
    expect(result.guards.filter((g) => !g.passed).map((g) => g.attempt)).toEqual([1, 2]);
  });

  test("an outcome outside the vocabulary gives no outcome: the control failed", async () => {
    const { step } = recorded({ draft: { ...good, outcome: "Mostly effective" } });
    const result = await propose(step);
    expect(result).toMatchObject({ status: "failed", citations: [] });
    expect(result.outcome).toBeUndefined();
    expect(result.guards).toHaveLength(12);
    expect(result.failure?.message).toBe("The proposal's outcome is not one of the IRAP outcomes");
  });

  test("an evidence quality outside the scale is left out", async () => {
    const { step } = recorded({ draft: { ...good, evidenceQuality: "Superb" } });
    const result = await propose(step);
    expect(result.status).toBe("needs-assessor");
    expect(result.quality).toBeUndefined();
  });

  test("a model error before any draft fails the control, with the model's reason", async () => {
    const { step, requests } = recorded(undefined);
    expect(await propose(step)).toEqual({
      ismId: ISM,
      status: "failed",
      citations: [],
      guards: [],
      failure: {
        code: "INTERNAL_MODEL_REPLY_INVALID",
        message: "The stub model has no answer for this prompt",
      },
    });
    expect(requests).toHaveLength(1);
  });
});

import { describe, expect, test } from "bun:test";
import { Answer, type AskTurn, type Chunk, ChunkId, ok, type PartsDraft } from "@aa/core";
import { answerQuestion } from "#src/index.ts";
import { CONFIG, FILE, fixtureSources, POLICY, scriptedModel, type Turn } from "./support.ts";

/**
 * ask@4 (#273): an answer in parts, each checked on its own; a part whose citations still fail
 * after the retry is withheld and the rest shown (A2); a correction goes beside its part (A3);
 * the cutoff defaults and is reported (A1); a follow-up is sent with the last turns (A9).
 */
const QUESTION = "How long until a workstation session locks, and who approved the policy?";
const LOCKS = {
  text: "Workstations lock after 15 minutes of inactivity.",
  citations: [{ chunkId: CONFIG.id, quote: "lock sessions after 15 minutes of inactivity" }],
};
const APPROVER = {
  text: "The security manager approved the policy.",
  citations: [{ chunkId: POLICY.id, quote: "The security manager approved it." }],
};

interface Options {
  readonly chunks?: readonly Chunk[];
  readonly previous?: readonly AskTurn[];
  readonly question?: string;
  readonly contexts?: ReadonlyMap<string, string>;
}

async function ask(turns: readonly Turn[], options: Options = {}) {
  const model = scriptedModel(turns);
  const { sources, searches } = fixtureSources(options.chunks);
  const search = sources.search;
  const withContexts: typeof search = async (...args) => {
    const hits = await search(...args);
    if (!hits.ok) return hits;
    return ok(hits.value.map((hit) => ({ ...hit, context: options.contexts?.get(hit.chunk.id) })));
  };
  const input = {
    llm: model.llm,
    sources: { ...sources, search: withContexts },
    model: "synthetic-model",
    defaultAsOf: "2026-11-30",
    ...(options.previous === undefined ? {} : { previous: options.previous }),
  };
  const answer = await answerQuestion(input, options.question ?? QUESTION);
  if (!answer.ok) throw new Error(answer.error.message);
  const sent = JSON.parse(model.requests[0]?.messages[1]?.content ?? "{}");
  return { answer: Answer.parse(answer.value), requests: model.requests, searches, sent };
}

describe("answerQuestion under ask@4", () => {
  test("answers in parts, each with its verified citations, judged at the default cutoff", async () => {
    const draft: PartsDraft = { parts: [LOCKS], notShown: ["who approved the policy"] };
    const { answer, sent } = await ask([{ draft }]);
    expect(answer).toMatchObject({
      status: "answered",
      promptVersion: "ask@4",
      asOf: "2026-11-30",
      answer: LOCKS.text,
      notShown: ["who approved the policy"],
    });
    expect(answer.parts?.map((part) => [part.text, part.citations.length])).toEqual([
      [LOCKS.text, 1],
    ]);
    expect(sent.asOf).toBe("2026-11-30");
    expect(sent).not.toHaveProperty("previous");
  });

  test("shows the parts backed by verified quotes after the retry, and withholds the rest (A2)", async () => {
    const draft: PartsDraft = { parts: [LOCKS, APPROVER] };
    const { answer, requests } = await ask([{ draft }, { draft }]);
    expect(answer).toMatchObject({
      status: "partial",
      answer: LOCKS.text,
      dropped: 1,
      reasonCodes: ["invalid-quote"],
    });
    expect(answer.citations.map((citation) => citation.span.chunkId)).toEqual([CONFIG.id]);
    expect(requests).toHaveLength(2);
    expect(requests[1]?.messages.at(-1)?.content).toContain("Refused citation indexes: 1.0.");
  });

  test("withholds the answer when no part is left", async () => {
    const draft: PartsDraft = { parts: [APPROVER] };
    expect((await ask([{ draft }, { draft }])).answer).toMatchObject({
      status: "unsupported",
      reasonCodes: ["invalid-quote"],
      citations: [],
    });
  });

  test("a part with a refused citation and a verified one stands on the verified one", async () => {
    const both = { ...LOCKS, citations: [...LOCKS.citations, ...APPROVER.citations] };
    const { answer } = await ask([{ draft: { parts: [both] } }, { draft: { parts: [both] } }]);
    expect(answer).toMatchObject({ status: "partial", dropped: 0 });
    expect(answer.citations).toHaveLength(1);
  });

  test("an insufficient answer shows nothing and needs no retry", async () => {
    const draft: PartsDraft = {
      parts: [{ text: "Insufficient evidence.", citations: [] }],
      insufficient: true,
    };
    const { answer, requests } = await ask([{ draft }]);
    expect(answer).toMatchObject({ status: "insufficient-evidence", citations: [] });
    expect(answer).not.toHaveProperty("parts");
    expect(requests).toHaveLength(1);
  });

  test("a draft that cites nothing is insufficient evidence, even without the flag", async () => {
    const draft: PartsDraft = {
      parts: [{ text: "The evidence does not say how many people work there.", citations: [] }],
      notShown: ["the size of the marketing team"],
    };
    const { answer, requests } = await ask([{ draft }]);
    expect(answer).toMatchObject({ status: "insufficient-evidence", citations: [] });
    expect(answer).not.toHaveProperty("parts");
    expect(requests).toHaveLength(1);
  });

  test("an uncited part beside a cited one is still withheld on its own (A2)", async () => {
    const uncited = { text: "Its budget is not stated.", citations: [] };
    const draft: PartsDraft = { parts: [LOCKS, uncited] };
    const { answer } = await ask([{ draft }, { draft }]);
    expect(answer).toMatchObject({ status: "partial", dropped: 1, answer: LOCKS.text });
  });

  test("a follow-up is sent with the last two turns and searched with the question before it", async () => {
    const previous = [1, 2, 3].map((n) => ({ question: `Question ${n}?`, answer: `Answer ${n}.` }));
    const { sent, searches } = await ask([{ draft: { parts: [LOCKS] } }], {
      previous,
      question: "And on servers?",
    });
    expect(sent.previous).toEqual(previous.slice(1));
    expect(searches).toEqual(["And on servers?\nQuestion 3?"]);
  });

  test("each span goes with its page and context header; a quote from the header is refused", async () => {
    const paged = { ...CONFIG, page: 4 };
    const contexts = new Map([[paged.id as string, "File: config.txt | Section: Session lock"]]);
    const fromHeader = {
      text: "Locks are set.",
      citations: [{ chunkId: paged.id, quote: "Section: Session lock" }],
    };
    const { answer, sent } = await ask(
      [{ draft: { parts: [fromHeader] } }, { draft: { parts: [fromHeader] } }],
      {
        chunks: [paged, POLICY],
        contexts,
      },
    );
    expect(sent.evidence[0]).toEqual({
      spanId: paged.id,
      file: FILE.originalPath,
      page: 4,
      context: "File: config.txt | Section: Session lock",
      text: paged.text,
    });
    expect(answer.status).toBe("unsupported");
  });
});

describe("policy review under ask@4", () => {
  const APPROVED = {
    ...POLICY,
    id: ChunkId.generate(),
    text: "Status: Approved\nApproved: 2025-01-10\nNext review due: 2026-01-10",
  };
  const status = { chunkId: APPROVED.id, quote: APPROVED.text };

  test("a question on whether a policy applies is answered, not withheld for want of a review claim (A1)", async () => {
    const applies = { text: "The policy applies to contractors.", citations: [status] };
    const { answer } = await ask([{ draft: { parts: [applies] } }], {
      chunks: [APPROVED],
      question: "Does the access policy apply to contractors?",
    });
    expect(answer.status).toBe("answered");
  });

  test("a part stating a policy's currency for a question that asks needs a claim; others stand", async () => {
    const current = { text: "The access policy is current.", citations: [status] };
    const lock = { ...LOCKS };
    const { answer } = await ask(
      [{ draft: { parts: [lock, current] } }, { draft: { parts: [lock, current] } }],
      {
        chunks: [CONFIG, APPROVED],
        question: "Is the access policy current, and when do sessions lock?",
      },
    );
    expect(answer).toMatchObject({
      status: "partial",
      dropped: 1,
      reasonCodes: ["unverified-policy-review"],
    });
  });

  test("a claim that contradicts its fields keeps the part and adds the correction beside it (A3)", async () => {
    const wrong = {
      text: "The access policy is current and not due for review.",
      citations: [status],
      claims: [{ citation: 0, reviewState: "not-due" as const }],
    };
    const { answer } = await ask([{ draft: { parts: [LOCKS, wrong] } }], {
      chunks: [CONFIG, APPROVED],
      question: "Is the access policy current, and when do sessions lock?",
    });
    expect(answer.status).toBe("answered");
    expect(answer.parts?.map((part) => part.text)).toEqual([LOCKS.text, wrong.text]);
    expect(answer.parts?.[0]?.correction).toBeUndefined();
    expect(answer.parts?.[1]?.correction).toContain("2026-01-10, overdue as of 2026-11-30");
  });
});

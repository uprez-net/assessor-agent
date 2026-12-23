import { expect, test } from "bun:test";
import { Answer, type AnswerDraft, type Chunk, ChunkId } from "@aa/core";
import fc from "fast-check";
import { answerQuestion } from "#src/ask.ts";
import { assessmentCutoff, checkPolicyReview } from "#src/policy-review.ts";
import { ASK_PROMPTS, type VersionedPrompt } from "#src/prompts.ts";
import { CONFIG, fixtureSources, POLICY, scriptedModel } from "./support.ts";

/** Review checks under ask@3 (one part); ask-parts.test.ts checks them part by part. */
/** ask@3, the second question prompt the agent ships. */
const ASK_V3 = ASK_PROMPTS[1] as VersionedPrompt;
/** ask@3 answers all or nothing: a contradicted claim replaces the answer with the correction. */
const shownText = (answer: Answer) => answer.answer;

const APPROVED = {
  ...POLICY,
  text: "Status: Approved\nApproved: 2025-01-10\nNext review due: 2026-01-10",
};
const DRAFT = { ...CONFIG, text: "Status: Draft\nNext review due: 2027-01-10" };
const QUESTION = "Is the logging policy current as of 2026-12-21 and operating effectively?";
const WRONG: AnswerDraft = {
  answer: "The current approved policy is still within review and is operating effectively.",
  citations: [APPROVED, DRAFT].map(({ id, text }) => ({ chunkId: id, quote: text })),
  claims: [
    { citation: 0, reviewState: "not-due" },
    { citation: 1, reviewState: "not-due" },
  ],
};

async function ask(
  draft = WRONG,
  approved = APPROVED,
  asOf?: string,
  chunks: readonly Chunk[] = [approved, DRAFT],
) {
  const model = scriptedModel([{ draft }, { draft }]);
  const { sources } = fixtureSources(chunks);
  const result = await answerQuestion(
    {
      llm: model.llm,
      model: "synthetic",
      sources,
      prompt: ASK_V3,
      ...(asOf === undefined ? {} : { asOf }),
    },
    QUESTION,
  );
  if (!result.ok) throw new Error(result.error.message);
  return Answer.parse(result.value);
}

test("replaces the ask@3 answer with the conclusion the fields support, inferring no effectiveness (A3)", async () => {
  const answer = await ask();
  const corrected =
    "The cited policy revision is marked approved. Its review date is 2026-01-10, overdue as of 2026-12-21. Assess operating effectiveness using separate evidence.";
  expect(answer).toMatchObject({ status: "answered", asOf: "2026-12-21", answer: corrected });
  expect(answer.parts).toEqual([{ text: corrected, citations: answer.citations }]);
  expect(answer.citations.map(({ span }) => span.quote)).toEqual([APPROVED.text, DRAFT.text]);
});

test("withholds uncited, incomplete, or conflicting policy fields", async () => {
  expect(await ask({ ...WRONG, claims: [] })).toMatchObject({
    status: "unsupported",
    reasonCodes: ["unverified-policy-review"],
    citations: [],
  });
  const ambiguous = { ...APPROVED, text: `${APPROVED.text}\nNext review due: 2027-02-01` };
  for (const quote of [
    ambiguous.text,
    "Status: Approved\nApproved: 2025-01-10",
    "Status: Approved\nApproved: 2025-01-10\nNext review due: 2026-01-1",
  ]) {
    expect(
      await ask(
        {
          ...WRONG,
          citations: [{ chunkId: ambiguous.id, quote }],
          claims: [{ citation: 0, reviewState: "not-due" }],
        },
        ambiguous,
      ),
    ).toMatchObject({
      status: "unsupported",
      reasonCodes: ["unverified-policy-review"],
      citations: [],
    });
  }
});

/** Two approved documents and a renewal draft, each with its own front page (synthetic). */
const front = (lines: string) => ({ ...CONFIG, id: ChunkId.generate(), text: lines });
const PLAN = front(
  "Document ID: SYN-PLAN-1\nVersion: 3.2\nStatus: Approved\nApproved: 2026-10-02\nNext review due: 2027-04-02",
);
const ANNEX = front(
  "Document ID: SYN-PLAN-1-A\nVersion: 3.2\nStatus: Approved\nApproved: 2026-10-02\nNext review due: 2026-11-15",
);
const RENEWAL = front("Document ID: SYN-PLAN-1\nVersion: 3.3\nStatus: Draft - not approved");
const BOUNDARY = [PLAN, ANNEX, RENEWAL];
const cite = (chunks: readonly Chunk[]) =>
  chunks.map(({ id, text }) => ({ chunkId: id, quote: text }));

test("keeps an answer whose claims agree with every cited revision, drafts included", async () => {
  const draft: AnswerDraft = {
    answer: "Version 3.2 and its annex are approved; the annex review is overdue; 3.3 is a draft.",
    citations: cite(BOUNDARY),
    claims: [
      { citation: 0, reviewState: "not-due" },
      { citation: 1, reviewState: "overdue" },
      { citation: 2, reviewState: "unapproved" },
    ],
  };
  const answer = await ask(draft, PLAN, "2026-11-30", BOUNDARY);
  expect(answer).toMatchObject({ status: "answered", answer: draft.answer });
  expect(answer.parts?.[0]?.correction).toBeUndefined();
  expect(answer.citations).toHaveLength(3);
});

test("corrects a contradictory claim from each approved document's own fields", async () => {
  const draft: AnswerDraft = {
    answer: "Everything is current.",
    citations: cite(BOUNDARY),
    claims: [0, 1, 2].map((citation) => ({ citation, reviewState: "not-due" as const })),
  };
  const answer = await ask(draft, PLAN, "2026-11-30", BOUNDARY);
  expect(shownText(answer)).toBe(
    "SYN-PLAN-1 version 3.2 is marked approved. Its review date is 2027-04-02, scheduled for a later date as of 2026-11-30. SYN-PLAN-1-A version 3.2 is marked approved. Its review date is 2026-11-15, overdue as of 2026-11-30. Assess operating effectiveness using separate evidence.",
  );
});

test("withholds a claim on a status that is neither approved nor a draft", async () => {
  const superseded = front("Status: Superseded\nNext review due: 2027-01-01");
  const draft: AnswerDraft = {
    answer: "The superseded revision is not due.",
    citations: cite([superseded]),
    claims: [{ citation: 0, reviewState: "not-due" }],
  };
  expect(await ask(draft, superseded, "2026-11-30", [superseded])).toMatchObject({
    status: "unsupported",
    reasonCodes: ["unverified-policy-review"],
  });
});

test("an answer that assesses no policy keeps unverifiable claims, but contradictions are corrected", async () => {
  const footer = front("The footer has no approval status and is quarantined for assessor review.");
  const ask = async (draft: AnswerDraft, chunks: readonly Chunk[]) => {
    const model = scriptedModel([{ draft }, { draft }]);
    const { sources } = fixtureSources(chunks);
    const input = {
      llm: model.llm,
      model: "synthetic",
      sources,
      asOf: "2026-11-30",
      prompt: ASK_V3,
    };
    const result = await answerQuestion(input, "What can the footer establish?");
    if (!result.ok) throw new Error(result.error.message);
    return Answer.parse(result.value);
  };
  const unverifiable: AnswerDraft = {
    answer: "The footer establishes nothing; it is quarantined for assessor review.",
    citations: cite([footer]),
    claims: [{ citation: 0, reviewState: "unapproved" }],
  };
  expect(await ask(unverifiable, [footer])).toMatchObject({
    status: "answered",
    answer: unverifiable.answer,
  });
  const contradiction = {
    ...unverifiable,
    citations: cite([ANNEX]),
    claims: [{ citation: 0, reviewState: "not-due" as const }],
  };
  expect(shownText(await ask(contradiction, [ANNEX]))).toContain("overdue as of 2026-11-30");
});

test("the explicit cutoff takes precedence and a review is due on its date", async () => {
  const answer = await ask(WRONG, APPROVED, "2026-01-10");
  expect(answer.asOf).toBe("2026-01-10");
  expect(shownText(answer)).toContain("due that day as of 2026-01-10");
});

test("an explicitly named cutoff wins over other dates, and ambiguous dates need clarification", () => {
  expect(assessmentCutoff("25 days after 2026-01-01, as of 2026-01-26?")).toBe("2026-01-26");
  expect(assessmentCutoff("Between 2026-01-01 and 2026-01-26?")).toBeUndefined();
  expect(assessmentCutoff("As of 2026-02-30?")).toBeUndefined();
  fc.assert(
    fc.property(fc.integer({ min: 1, max: 28 }), (day) => {
      const date = `2026-02-${String(day).padStart(2, "0")}`;
      expect(assessmentCutoff(`Policy as-of ${date}, review due 2026-03-31?`)).toBe(date);
      expect(assessmentCutoff(`Policy as of ${date}?`, "2025-01-01")).toBe("2025-01-01");
    }),
  );
});

test("the review check follows questions on approval, review, currency or expiry, not on applying (A1)", () => {
  const part = { text: "The policy is approved and current." };
  const kept = [
    "Does the access policy apply to contractors?",
    "Is the procedure valid for remote staff?",
    "Is the policy effective for cloud services?",
  ];
  for (const question of kept) {
    expect(checkPolicyReview(question, part, [], "2026-11-30")).toEqual({ kind: "kept" });
  }
  const asked = [
    "Is the access policy current?",
    "When was the procedure last reviewed?",
    "Has the policy expired?",
    "Who approved the policy?",
  ];
  for (const question of asked) {
    expect(checkPolicyReview(question, part, [], "2026-11-30")).toEqual({ kind: "unverified" });
  }
  // A direct yes or no answers the state asked about, so it is checked too.
  for (const text of ["Yes.", "No, it is not.", "yes - see the cited revision"]) {
    expect(checkPolicyReview(asked[0] as string, { text }, [], "2026-11-30")).toEqual({
      kind: "unverified",
    });
  }
  // A part that states no review state stands, whatever the question asks.
  const plain = { text: "Contractors are in scope." };
  expect(checkPolicyReview(asked[0] as string, plain, [], "2026-11-30")).toEqual({ kind: "kept" });
  expect(checkPolicyReview(kept[0] as string, { text: "Yes." }, [], "2026-11-30")).toEqual({
    kind: "kept",
  });
});

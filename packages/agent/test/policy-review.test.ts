import { expect, test } from "bun:test";
import { Answer, type AnswerDraft } from "@aa/core";
import fc from "fast-check";
import { answerQuestion } from "#src/ask.ts";
import { assessmentCutoff } from "#src/policy-review.ts";
import { CONFIG, fixtureSources, POLICY, scriptedModel } from "./support.ts";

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

async function ask(draft = WRONG, approved = APPROVED, asOf?: string) {
  const model = scriptedModel([{ draft }, { draft }]);
  const { sources } = fixtureSources([approved, DRAFT]);
  const result = await answerQuestion(
    { llm: model.llm, model: "synthetic", sources, ...(asOf === undefined ? {} : { asOf }) },
    QUESTION,
  );
  if (!result.ok) throw new Error(result.error.message);
  return Answer.parse(result.value);
}

test("replaces the contradictory conclusion without accepting the draft revision or inferring effectiveness", async () => {
  const answer = await ask();
  expect(answer).toMatchObject({ status: "answered", asOf: "2026-12-21" });
  expect(answer.answer).toBe(
    "The cited policy revision is marked approved. Its review date is 2026-01-10, overdue as of 2026-12-21. Assess operating effectiveness using separate evidence.",
  );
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

test("the explicit cutoff takes precedence and a review is due on its date", async () => {
  const answer = await ask(WRONG, APPROVED, "2026-01-10");
  expect(answer.asOf).toBe("2026-01-10");
  expect(answer.answer).toContain("due that day as of 2026-01-10");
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

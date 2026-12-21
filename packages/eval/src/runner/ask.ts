import { join } from "node:path";
import { ASK_PROMPTS, type AskInput, answerQuestion } from "@aa/agent";
import {
  type AnswerEval,
  aaError,
  type EvalCitation,
  err,
  LabelledQuestion,
  ok,
  parseJson,
  type Result,
} from "@aa/core";
import { answerCitations, answerMetrics, type ScoredAnswer } from "#src/metrics/answers.ts";
import { FIXTURES_DIR } from "#src/pack.ts";

export async function loadAnswerLabels(): Promise<Result<LabelledQuestion[]>> {
  const fixture = Bun.file(join(FIXTURES_DIR, "ask", "questions.json"));
  if (!(await fixture.exists()))
    return err(aaError("USER_NOT_FOUND", "The bundled question labels are missing"));
  return parseJson(LabelledQuestion.array(), await fixture.text(), (cause) =>
    aaError("INTERNAL_UNEXPECTED", "The bundled question labels are invalid", cause),
  );
}

/** Retrieval is measured on the exact context the agent sends, independent of the reply. */
export async function runAnswerEvaluation(
  input: AskInput,
  labels: readonly LabelledQuestion[],
): Promise<Result<AnswerEval>> {
  const paths = new Map(input.sources.files.map(({ id, originalPath }) => [id, originalPath]));
  const results: AnswerEval = [];
  for (const prompt of ASK_PROMPTS) {
    const scored: ScoredAnswer[] = [];
    const cases: AnswerEval[number]["cases"] = [];
    for (const label of labels) {
      const retrieved: EvalCitation[] = [];
      const answer = await answerQuestion(
        {
          ...input,
          prompt,
          sources: {
            ...input.sources,
            search: async (...args) => {
              const hits = await input.sources.search(...args);
              if (hits.ok)
                for (const { chunk } of hits.value) {
                  const path = paths.get(chunk.fileId);
                  if (path !== undefined) retrieved.push({ path, quote: chunk.text });
                }
              return hits;
            },
          },
        },
        label.question,
      );
      if (!answer.ok) return answer;
      const item = {
        label,
        result: { ...answer.value, citations: answerCitations(answer.value.citations), retrieved },
      };
      scored.push(item);
      cases.push({
        question: label.question,
        status: answer.value.status,
        retrievalRecall: answerMetrics([item]).retrievalRecall,
      });
    }
    results.push({ prompt: prompt.version, metrics: answerMetrics(scored), cases });
  }
  return ok(results);
}

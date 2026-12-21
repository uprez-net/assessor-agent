import { AskReport } from "@aa/core";

/**
 * The Ask screen's pure parts (P14-T9): a turn's report read with `aa ask`'s own schema, what
 * each way of ending means in words, and Up and Down through the questions asked.
 */

/** The report of a turn, or null when it is not one `aa ask --json` would print. */
export const reportOf = (data: unknown): AskReport | null => {
  const parsed = AskReport.safeParse(data);
  return parsed.success ? parsed.data : null;
};

/**
 * The question to show after Up (-1) or Down (+1) from `at` in `asked` (oldest first); `at` is
 * `asked.length` while a new question is typed. Down past the newest gives an empty box.
 */
export function recall(
  asked: readonly string[],
  at: number,
  step: -1 | 1,
): { at: number; text: string } {
  const next = Math.max(0, Math.min(asked.length, at + step));
  return { at: next, text: asked[next] ?? "" };
}

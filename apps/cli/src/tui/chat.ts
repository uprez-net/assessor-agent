import {
  type AskReport,
  type AskTurn,
  askAnswerNotice,
  askCitationLocationText,
  askCutoffText,
  MAX_FOLLOW_UP_TURNS,
  type PlainDate,
  shownAnswerText,
} from "@aa/core";
import type { ShellStore } from "@aa/ui";
import { askSearchNote, renderAskText } from "#src/agent/render.ts";
import { askQuestion, BAD_QUESTION, MAX_QUESTION_CHARS } from "#src/commands/ask.ts";
import type { OpenEngagement } from "#src/engagement/session.ts";
import { shown } from "#src/output.ts";
import type { CommandDeps } from "#src/program.ts";
import { errorText, type ResultSink } from "#src/tui/action.ts";

/** Who answered, from what, and the cutoff it was judged at, under the answer. */
const byLine = (report: AskReport): string =>
  [
    report.model,
    `prompt ${report.promptVersion}`,
    `${report.spans} span${report.spans === 1 ? "" : "s"}`,
    ...(report.asOf === undefined ? [] : [askCutoffText(report.asOf)]),
  ].join(" · ");

/**
 * The questions answered so far in each open engagement and the answers shown, newest last, at
 * most `MAX_FOLLOW_UP_TURNS` (#273, A9): sent with the next question so "and for contractors?"
 * keeps its subject. Kept in memory only, and gone with the engagement's session.
 */
const TURNS = new WeakMap<OpenEngagement, AskTurn[]>();

/** Clear conversation (Ctrl-L, `/clear`, the app's Clear): the next question has no turns before it. */
export const forgetTurns = (opened: OpenEngagement): void => {
  TURNS.delete(opened);
};

/** Keeps the turn, unless the conversation `previous` was cleared while the model answered. */
function remember(
  opened: OpenEngagement,
  previous: readonly AskTurn[],
  question: string,
  report: AskReport,
): void {
  if (TURNS.get(opened) !== previous) return;
  if (report.status !== "answered" && report.status !== "partial") return;
  const answer = shownAnswerText(report);
  if (answer === "") return;
  const turns = [...previous, { question, answer }];
  TURNS.set(opened, turns.slice(-MAX_FOLLOW_UP_TURNS));
}

/** Why an engagement with no evidence gets no answer, and what to do; the model was not asked. */
const NO_FILES =
  "This engagement holds no evidence yet, so there is nothing to answer from and the model was not asked. Type /ingest and a folder or file to add evidence, then ask again.";

/**
 * Shows `aa ask`'s report as a turn of the conversation: an answer with each verified quote and
 * its file (FR-21), or, when there is none, why, as the CLI says it. Client text is made
 * terminal-safe here, as the CLI's renderer does.
 */
export function showAnswer(store: ShellStore, report: AskReport): void {
  if (report.parts !== undefined && report.parts.length > 0) {
    store.append({
      kind: "answer",
      text: shown(shownAnswerText(report)),
      citations: report.citations.map((citation) => ({
        file: askCitationLocationText(citation),
        quote: shown(citation.span.quote),
      })),
      by: byLine(report),
    });
    if (report.notShown !== undefined) {
      const text = `Not shown in the evidence: ${report.notShown.map(shown).join("; ")}`;
      store.append({ kind: "notice", text, tone: "info" });
    }
    if (report.status === "partial") {
      store.append({ kind: "notice", text: askAnswerNotice(report), tone: "warning" });
    }
    keywordNote(store, report);
    return;
  }
  if (report.status === "no-files") {
    store.append({ kind: "output", title: "No evidence yet", text: NO_FILES, tone: "warning" });
    keywordNote(store, report);
    return;
  }
  const tone =
    report.status === "no-evidence" || report.status === "insufficient-evidence"
      ? "warning"
      : "error";
  // renderAskText already ends with the keyword-only note, so it is shown once.
  store.append({ kind: "output", title: "No answer", text: renderAskText(report).trimEnd(), tone });
}

/** The note that the evidence search ran its keyword leg alone (#269). */
function keywordNote(store: ShellStore, report: AskReport): void {
  if (report.keywordOnly !== undefined) {
    store.append({ kind: "notice", text: askSearchNote(report).trim(), tone: "warning" });
  }
}

/**
 * A question typed in the input box: the user's turn, then the model's answer from the evidence.
 * The report itself, as `aa ask --json` prints it, also goes to `results` when given (P14-T2).
 */
export async function chat(
  store: ShellStore,
  opened: OpenEngagement,
  deps: CommandDeps,
  question: string,
  results?: ResultSink,
  asOf?: PlainDate,
): Promise<void> {
  const typed = question.trim();
  store.append({ kind: "user", text: shown(typed) });
  if (typed === "" || typed.length > MAX_QUESTION_CHARS) {
    store.append({ kind: "notice", text: errorText(BAD_QUESTION), tone: "error" });
    return;
  }
  const previous = TURNS.get(opened) ?? [];
  TURNS.set(opened, previous);
  const result = await askQuestion(opened, deps, typed, { asOf, previous });
  if (result.ok) remember(opened, previous, typed, result.value);
  if (result.ok) results?.("Ask", result.value);
  if (result.ok) showAnswer(store, result.value);
  else
    store.append({
      kind: "output",
      title: "No answer",
      text: errorText(result.error),
      tone: "error",
    });
}

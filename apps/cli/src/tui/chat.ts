import { type AskReport, askCitationLocationText, type PlainDate } from "@aa/core";
import type { ShellStore } from "@aa/ui";
import { askSearchNote, renderAskText } from "#src/agent/render.ts";
import { askQuestion, BAD_QUESTION, MAX_QUESTION_CHARS } from "#src/commands/ask.ts";
import type { OpenEngagement } from "#src/engagement/session.ts";
import { shown } from "#src/output.ts";
import type { CommandDeps } from "#src/program.ts";
import { errorText, type ResultSink } from "#src/tui/action.ts";

/** Who answered and from what, under the answer. */
const byLine = (report: AskReport): string =>
  `${report.model} · prompt ${report.promptVersion} · ${report.spans} span${report.spans === 1 ? "" : "s"}`;

/** Why an engagement with no evidence gets no answer, and what to do; the model was not asked. */
const NO_FILES =
  "This engagement holds no evidence yet, so there is nothing to answer from and the model was not asked. Type /ingest and a folder or file to add evidence, then ask again.";

/**
 * Shows `aa ask`'s report as a turn of the conversation: an answer with each verified quote and
 * its file (FR-21), or, when there is none, why, as the CLI says it. Client text is made
 * terminal-safe here, as the CLI's renderer does.
 */
export function showAnswer(store: ShellStore, report: AskReport): void {
  showAnswerOnly(store, report);
  if (report.keywordOnly !== undefined) {
    store.append({ kind: "notice", text: askSearchNote(report).trim(), tone: "warning" });
  }
}

function showAnswerOnly(store: ShellStore, report: AskReport): void {
  if (report.status === "answered" && report.answer !== undefined) {
    store.append({
      kind: "answer",
      text: shown(report.answer),
      citations: report.citations.map((citation) => ({
        file: askCitationLocationText(citation),
        quote: shown(citation.span.quote),
      })),
      by: byLine(report),
    });
    return;
  }
  if (report.status === "no-files") {
    store.append({ kind: "output", title: "No evidence yet", text: NO_FILES, tone: "warning" });
    return;
  }
  const tone =
    report.status === "no-evidence" || report.status === "insufficient-evidence"
      ? "warning"
      : "error";
  store.append({ kind: "output", title: "No answer", text: renderAskText(report).trimEnd(), tone });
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
  const result = await askQuestion(opened, deps, typed, asOf);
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

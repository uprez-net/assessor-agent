import {
  type AnswerPart,
  type AskReport,
  askAnswerNotice,
  askCitationLocationText,
  askCutoffText,
  CORRECTION_LABEL,
  KEYWORD_ONLY,
  type MapReport,
  type Proposal,
  type Span,
} from "@aa/core";
import { shown } from "#src/output.ts";

/**
 * The text views of `aa map`, `aa ask` and the model step of `aa gaps` (P5-T4). Rationales,
 * answers and quotes are client-derived text: each is shown on one terminal-safe line (`shown`).
 * Every quote shown is a span the guards verified, with the id of the span it is in.
 */

const quoteLine = (span: Span, where = span.chunkId as string) =>
  `      [${where}] "${shown(span.quote)}"\n`;

/** One proposal: its control, status, outcome and quality, rationale and verified quotes. */
export function proposalLines(proposal: Proposal): string {
  const outcome = proposal.outcome === undefined ? "" : ` ${proposal.outcome}`;
  const quality = proposal.evidenceQuality === undefined ? "" : ` (${proposal.evidenceQuality})`;
  const lines = [`  ${proposal.ismId} ${proposal.status}:${outcome}${quality}\n`];
  if (proposal.rationale !== undefined) lines.push(`      ${shown(proposal.rationale)}\n`);
  lines.push(...proposal.citations.map((span) => quoteLine(span)));
  if (proposal.citations.length === 0) lines.push("      No verified citation.\n");
  return lines.join("");
}

/** The proposals of a run, with who proposed them, and what a stop left; the assessor decides each. */
export function proposalsText(proposals: readonly Proposal[], notAssessed = 0): string {
  const first = proposals[0];
  const by = first === undefined ? "" : ` by ${first.model}, prompt ${first.promptVersion}`;
  const head = `\nProposals${by} (${proposals.length}), for the assessor to decide:\n`;
  const left = notAssessed === 1 ? "1 control has" : `${notAssessed} controls have`;
  const stopped = notAssessed === 0 ? "" : `\nStopped early: ${left} no new proposal.\n`;
  return head + proposals.map(proposalLines).join("") + stopped;
}

/** `aa map`. */
export const renderMapText = (report: MapReport): string =>
  `Mapped evidence to controls on engagement ${report.engagementId}.\n${proposalsText(report.proposals, report.notAssessed)}`;

/** The one line under an answer when its evidence search ran the keyword leg alone (#269). */
export const askSearchNote = (report: AskReport): string =>
  report.keywordOnly === undefined ? "" : `  Note: ${KEYWORD_ONLY[report.keywordOnly]}.\n`;

/** One part of an answer: its words, the quotes it rests on, and the code's correction if any. */
const partLines = (part: AnswerPart): string[] => [
  `${shown(part.text)}\n`,
  ...part.citations.map((citation) => quoteLine(citation.span, askCitationLocationText(citation))),
  ...(part.correction === undefined ? [] : [`  ${CORRECTION_LABEL}: ${shown(part.correction)}\n`]),
];

/**
 * `aa ask`: each part of the answer with the quotes it rests on, what the evidence does not show,
 * the cutoff it was judged at and who answered (#273); for a partial answer, that parts were
 * withheld; or, with no answer, why.
 */
export function renderAskText(report: AskReport): string {
  const by = `${report.model}, prompt ${report.promptVersion}, from ${report.spans} spans`;
  const note = askSearchNote(report);
  const cutoff = report.asOf === undefined ? "" : ` ${askCutoffText(report.asOf)}`;
  if (report.parts === undefined || report.parts.length === 0) {
    const why =
      report.error === undefined ? "" : `\n  ${report.error.message} (${report.error.code})`;
    return `${askAnswerNotice(report)} (${by})${why}\n${note}`;
  }
  const notShown = report.notShown?.map(shown).join("; ");
  return [
    ...report.parts.flatMap(partLines),
    ...(notShown === undefined ? [] : [`  Not shown in the evidence: ${notShown}\n`]),
    `  Cited from the evidence (${by}).${cutoff}\n`,
    ...(report.status === "partial" ? [`  Note: ${askAnswerNotice(report)}\n`] : []),
    note,
  ].join("");
}

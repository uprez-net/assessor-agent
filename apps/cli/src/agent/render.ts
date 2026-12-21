import {
  type AskReport,
  askCitationLocationText,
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

/** The proposals of a run, with who proposed them; the assessor decides each one. */
export function proposalsText(proposals: readonly Proposal[]): string {
  const first = proposals[0];
  const by = first === undefined ? "" : ` by ${first.model}, prompt ${first.promptVersion}`;
  const head = `\nProposals${by} (${proposals.length}), for the assessor to decide:\n`;
  return head + proposals.map(proposalLines).join("");
}

/** `aa map`. */
export const renderMapText = (report: MapReport): string =>
  `Mapped evidence to controls on engagement ${report.engagementId}.\n${proposalsText(report.proposals)}`;

const ASK_STATUS: Readonly<Record<Exclude<AskReport["status"], "answered">, string>> = {
  unsupported: "The model's answer did not cite the evidence word for word, so it is withheld.",
  "no-files":
    "The engagement holds no evidence yet, so there is nothing to answer from; the model was not asked. Ingest evidence first (aa ingest).",
  "no-evidence":
    "No evidence matches the question; the model was not asked. Ask about what the evidence says.",
  failed: "The model gave no usable answer.",
};

/** `aa ask`: the answer and the quotes it rests on, or why there is none. */
export function renderAskText(report: AskReport): string {
  const by = `${report.model}, prompt ${report.promptVersion}, from ${report.spans} spans`;
  if (report.status !== "answered" || report.answer === undefined) {
    const why =
      report.error === undefined ? "" : `\n  ${report.error.message} (${report.error.code})`;
    return `${ASK_STATUS[report.status === "answered" ? "failed" : report.status]} (${by})${why}\n`;
  }
  const cited = report.citations.map((citation) =>
    quoteLine(citation.span, askCitationLocationText(citation)),
  );
  return [`${shown(report.answer)}\n`, `  Cited (${by}):\n`, ...cited].join("");
}

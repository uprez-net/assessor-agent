import type { AssessmentDegree, AssessmentOutcome, DocumentsReviewedRow } from "@aa/core";
import type { DecidedControl, DecidedControls } from "#src/decided.ts";

/**
 * The report draft's model (P6-T2, #173) and the helpers its sections are built with. The
 * Markdown and DOCX views render this model; the sections live in `report-sections.ts` and
 * `report-findings.ts`, put together in ASD's order by `report.ts`.
 */

/**
 * One block of a section: plain text, a note to the assessor (shown in italics), a subheading
 * inside the section (the ISM guidelines of section 8.1), or a table.
 */
export type ReportBlock =
  | { readonly kind: "text"; readonly text: string }
  | { readonly kind: "note"; readonly text: string }
  | { readonly kind: "heading"; readonly text: string }
  | {
      readonly kind: "table";
      readonly headers: readonly string[];
      readonly rows: readonly (readonly string[])[];
    };

/** One section; its title starts with the number of the ASD template section it feeds. */
export interface ReportSection {
  readonly title: string;
  readonly blocks: readonly ReportBlock[];
}

export interface ReportDraft {
  /** The classification marking, at the top and foot of every view (SR-12). */
  readonly marking: string;
  readonly title: string;
  /** Says it is a draft built from assessor decisions, and what it covers. */
  readonly notice: string;
  readonly sections: readonly ReportSection[];
}

/** What the report reads besides the decided controls. */
export interface ReportInput {
  readonly decided: DecidedControls;
  /** The documents-reviewed rows (the FR-49 rule's output), in its order. */
  readonly documentsReviewed: readonly DocumentsReviewedRow[];
  /** When the draft was built, as an ISO instant. */
  readonly at: string;
  /** The assessment's degree, one for the whole assessment (#225), if the assessor gave it. */
  readonly degree?: AssessmentDegree | undefined;
}

export const DRAFT_NOTE = "Draft: not yet approved by the assessor.";

export const text = (value: string): ReportBlock => ({ kind: "text", text: value });
export const note = (value: string): ReportBlock => ({ kind: "note", text: value });
export const heading = (value: string): ReportBlock => ({ kind: "heading", text: value });
export const table = (
  headers: readonly string[],
  rows: readonly (readonly string[])[],
): ReportBlock => ({ kind: "table", headers, rows });

export const controls = (count: number) => `${count} ${count === 1 ? "control" : "controls"}`;

export const withOutcome = (
  rows: readonly DecidedControl[],
  outcomes: readonly AssessmentOutcome[],
) => rows.filter((row) => outcomes.includes(row.outcome.outcome));

/** Control, outcome and justification, the columns most sections show. */
export const outcomeTable = (rows: readonly DecidedControl[]): ReportBlock =>
  table(
    ["Control", "Outcome", "Justification"],
    rows.map((row) => [row.control.ismId, row.outcome.outcome, row.justification ?? ""]),
  );

/** One section, marked as a draft. */
export const section = (title: string, blocks: readonly ReportBlock[]): ReportSection => ({
  title,
  blocks: [note(DRAFT_NOTE), ...blocks],
});

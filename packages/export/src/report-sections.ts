import type { AssessmentDegree, AssessmentOutcome, DocumentsReviewedRow } from "@aa/core";
import type { DecidedControls } from "#src/decided.ts";
import {
  controls,
  note,
  outcomeTable,
  type ReportSection,
  section,
  table,
  text,
  withOutcome,
} from "#src/report-model.ts";

/**
 * The report draft's summary and assessment-detail sections (P6-T2, #173), each titled with the
 * section of ASD's IRAP Assessment Report Template V1.0 (2025) it feeds: the executive summary
 * with the strengths and weaknesses (3, 3.1, asked again in 7.1), the assessment degree (6.1,
 * #225), the evidence collected (6.2),
 * and the boundary, exclusions and limitations (6.3). What only the assessor can write is a note
 * saying so.
 */

export function executiveSummary(decided: DecidedControls): ReportSection {
  const inScope = decided.rows.length + decided.undecided.length;
  const counts = new Map<AssessmentOutcome, number>();
  for (const row of decided.rows) {
    counts.set(row.outcome.outcome, (counts.get(row.outcome.outcome) ?? 0) + 1);
  }
  return section("3 Executive summary", [
    text(
      `The assessment covered the ${decided.classification} baseline of the ISM, release ${decided.ismVersion}: ${controls(inScope)} in scope, ${decided.rows.length} with an assessor decision.`,
    ),
    table(
      ["Outcome", "Controls"],
      [...counts].map(([outcome, count]) => [outcome, String(count)]),
    ),
    note(
      "For the assessor: describe the system's purpose, users, hosting and the data it holds (sections 4 and 5).",
    ),
  ]);
}

export function strengths(decided: DecidedControls): ReportSection {
  const rows = withOutcome(decided.rows, ["Effective", "Alternate control"]);
  return section("3.1 and 7.1 Strengths", [
    rows.length === 0
      ? text("No control was assessed as Effective or met by an alternate control.")
      : table(
          ["Control", "Outcome", "Evidence quality", "Justification"],
          rows.map((row) => [
            row.control.ismId,
            row.outcome.outcome,
            row.evidenceQuality ?? "",
            row.justification ?? "",
          ]),
        ),
  ]);
}

export function weaknesses(decided: DecidedControls): ReportSection {
  const rows = withOutcome(decided.rows, ["Ineffective", "Not implemented"]);
  return section("3.1 and 7.1 Weaknesses", [
    rows.length === 0
      ? text("No control was assessed as Ineffective or Not implemented.")
      : outcomeTable(rows),
    note("For the assessor: describe the impact of each weakness. Assessors do not rate risk."),
  ]);
}

/**
 * The methodology's one fact `aa` holds: the degree the assessor chose for the whole assessment,
 * in the IRAP Common Assessment Framework's terms (#225). Without one, the assessor is asked.
 */
export function methodology(
  degree: AssessmentDegree | undefined,
  undecided: number,
): ReportSection {
  // A partial draft leaves controls in scope undecided (6.3), so the degree covers only the rest.
  const coverage =
    undecided === 0
      ? "for every control in scope"
      : "for the controls in scope that were decided; section 6.3 Limitations lists those not covered";
  return section("6.1 Assessment methodology", [
    degree === undefined
      ? note(
          "For the assessor: state the assessment's degree (Basic, Focused or Comprehensive), or give it with aa export --degree.",
        )
      : text(
          `The assessment was carried out to the ${degree} degree of the IRAP Common Assessment Framework, ${coverage}.`,
        ),
    note("For the assessor: describe the methodology, the assessment team and the site visits."),
  ]);
}

/** The evidence's description: the facts its front page and file state, and its digest. */
function evidenceDescription(row: DocumentsReviewedRow): string {
  const facts = [
    row.documentId,
    row.version === undefined ? undefined : `version ${row.version}`,
    row.approved === undefined ? undefined : `approved ${row.approved}`,
    `marking ${row.label}`,
    row.title === undefined ? undefined : `file ${row.path}`,
    `SHA-256 ${row.sha256}`,
  ];
  return facts.filter((fact) => fact !== undefined).join("; ");
}

/** A kind as a table shows it: `policy` as `Policy`; a kind not found as `Document`. */
const kindLabel = (row: DocumentsReviewedRow) =>
  row.kind === undefined ? "Document" : `${row.kind[0]?.toUpperCase()}${row.kind.slice(1)}`;

export function evidenceCollection(rows: readonly DocumentsReviewedRow[]): ReportSection {
  return section("6.2 Sampling and evidence collection", [
    rows.length === 0
      ? text("No evidence was ingested.")
      : table(
          ["Evidence name", "Evidence type", "Evidence description"],
          rows.map((row) => [row.title ?? row.path, kindLabel(row), evidenceDescription(row)]),
        ),
    note("For the assessor: describe how evidence was sampled and collected."),
  ]);
}

export function boundary(decided: DecidedControls): ReportSection {
  const notApplicable = withOutcome(decided.rows, ["Not applicable"]);
  const out = decided.outOfScope;
  return section("6.3 Assessment boundary and exclusions", [
    text(
      out.length === 0
        ? "The assessor placed no control of the baseline out of scope."
        : `The assessor placed ${controls(out.length)} of the baseline out of scope:`,
    ),
    ...(out.length === 0
      ? []
      : [
          table(
            ["Control", "Reason"],
            out.map((mark) => [mark.ismId, mark.reason]),
          ),
        ]),
    ...(notApplicable.length === 0
      ? []
      : [
          text("Controls the assessor found not applicable to the system:"),
          outcomeTable(notApplicable),
        ]),
    note(
      "For the assessor: describe the system's components, interfaces and what lies outside it.",
    ),
  ]);
}

export function limitations(decided: DecidedControls): ReportSection {
  const rows = withOutcome(decided.rows, ["Not assessed", "No visibility"]);
  const { undecided } = decided;
  return section("6.3 Limitations", [
    rows.length === 0
      ? text("Every decided control was assessed with visibility of its evidence.")
      : outcomeTable(rows),
    ...(undecided.length === 0
      ? []
      : [
          text(
            `Not covered, for want of an assessor decision when this draft was built: ${controls(undecided.length)} in scope (${undecided.join(", ")}).`,
          ),
        ]),
  ]);
}

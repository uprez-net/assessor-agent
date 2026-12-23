import {
  ANNEX_IMPLEMENTATION_STATUS,
  ANNEX_OUTCOME,
  type AssessmentOutcome,
  annexImplementationSource,
  annexResponsibility,
  CLASSIFICATION_MARKING,
  Classification,
} from "@aa/core";
import type { CellValue } from "hucre";
import type { DecidedControl, DecidedControls } from "#src/decided.ts";

/**
 * The controls matrix's second sheet (#225): the same decided controls in the columns of ASD's
 * System Security Plan Annex Template (December 2026), so the assessor can paste them into ASD's
 * template. Our words are put into the template's lists (`ANNEX_OUTCOME` and the rest in
 * `@aa/core`); where one of the template's words stands for two of our outcomes, the comment
 * says which it was. Like the matrix, the sheet is marked above and below, and holds assessor
 * decisions only.
 */

/** The template's columns, in its order, with their widths in characters. */
export const ANNEX_COLUMNS: readonly (readonly [string, number])[] = [
  ["Guideline", 28],
  ["Section", 28],
  ["Topic", 28],
  ["Identifier", 12],
  ["Revision", 9],
  ["Updated", 9],
  ...Classification.options.map((label) => [label, 5] as const),
  ["Description", 60],
  ["Responsibility", 22],
  ["Implementation Status", 18],
  ["Implementation Source", 18],
  ["Assessment Outcome", 18],
  ["Assessment Comments", 60],
];

/** Our outcomes that share a template word with another of ours, so a comment names them. */
const FOLDED: readonly AssessmentOutcome[] = ["Alternate control", "Not implemented"];

/** The comment: the justification, then the outcome where the template's word folds it, then the provider. */
function comments(row: DecidedControl): string {
  const outcome = row.outcome.outcome;
  return [
    row.justification,
    FOLDED.includes(outcome) ? `Outcome: ${outcome}` : undefined,
    row.details?.provider === undefined ? undefined : `Provider: ${row.details.provider}`,
  ]
    .filter((line) => line !== undefined && line !== "")
    .join("\n");
}

/** One decided control as a row of the template. */
export function annexRow(row: DecidedControl): CellValue[] {
  const { control } = row;
  const outcome = row.outcome.outcome;
  const responsibility = row.details?.responsibility;
  return [
    control.family,
    control.section ?? null,
    control.topic,
    control.ismId,
    control.revision,
    control.updated,
    ...Classification.options.map((label) =>
      control.applicability.includes(label) ? "Yes" : "No",
    ),
    control.statement,
    annexResponsibility(outcome, responsibility),
    ANNEX_IMPLEMENTATION_STATUS[outcome],
    annexImplementationSource(outcome, responsibility),
    ANNEX_OUTCOME[outcome],
    comments(row) || null,
  ];
}

/** The sheet: marking, title, blank, header, one row per decided control, blank, marking. */
export function annexTable(decided: DecidedControls): CellValue[][] {
  const marking = [CLASSIFICATION_MARKING[decided.label]];
  return [
    marking,
    [
      `System security plan annex, ISM ${decided.ismVersion}, ${decided.classification} baseline, in the columns of ASD's System Security Plan Annex Template (December 2026): assessor decisions only`,
    ],
    [],
    ANNEX_COLUMNS.map(([header]) => header),
    ...decided.rows.map(annexRow),
    [],
    marking,
  ];
}

import {
  AssessmentOutcome,
  annexOutcomeOf,
  type BuiltInLintCheck,
  type FirmLintCheck,
  isIsmPrincipleId,
  type LintSeverity,
  OUTCOME_OF_ANNEX,
} from "@aa/core";
import type { ControlRow } from "#src/control-columns.ts";
import { evenText } from "#src/text.ts";

/**
 * The checks of matrix lint (FR-48, PRD task 12): the built-in ones, and the firm's own made from
 * its rule set. Each looks at one matrix row (copied text looks across rows) and says what is
 * wrong with it, the cell text it rests on and why.
 */

/** What one check found in one row. */
export interface Problem {
  readonly check: string;
  readonly severity: LintSeverity;
  readonly row: ControlRow;
  /** The cell text it rests on, for the finding's quotes. */
  readonly quotes: readonly string[];
  readonly detail: string;
}

type Found = Omit<Problem, "check" | "severity" | "row">;

/** A built-in check: what it finds in a row, given every row of the matrix. */
type BuiltIn = (row: ControlRow, rows: readonly ControlRow[]) => Found | undefined;

/** The severity each built-in check has unless the firm's rule set changes it. */
export const DEFAULT_SEVERITY: Readonly<Record<BuiltInLintCheck, LintSeverity>> = {
  "no-justification": "error",
  "effective-on-poor-evidence": "error",
  "inconsistent-term": "error",
  "copied-justification": "warning",
  "malformed-id": "error",
};

/** Text shorter than this is too little to call one justification a copy of another. */
const MIN_COPIED = 30;

const OUTCOMES = AssessmentOutcome.options;

/** The framework's outcome a cell names, in any case. */
const frameworkOutcomeOf = (cell: string) =>
  OUTCOMES.find((o) => o.toLowerCase() === cell.toLowerCase());

/**
 * An outcome as ASD's Cloud controls matrix template (December 2026) lists it: the framework's
 * word with each word capitalised, "Alternate Control" for "Alternate control" (#225).
 */
const titleCase = (outcome: AssessmentOutcome) =>
  outcome.replace(
    /(^|\s)(\p{Ll})/gu,
    (_, space: string, letter: string) => space + letter.toUpperCase(),
  );

/**
 * The framework's outcome a cell means: one of its own words, or the word ASD's System Security
 * Plan Annex Template uses for it (#225), so an annex in ASD's layout is graded the same way.
 */
const outcomeOf = (cell: string): AssessmentOutcome | undefined => {
  const annex = annexOutcomeOf(cell);
  return frameworkOutcomeOf(cell) ?? (annex === undefined ? undefined : OUTCOME_OF_ANNEX[annex]);
};

/** The row's control, as lint names it in a message: its ISM id, else as written. */
export const controlName = (row: ControlRow) => row.ismId ?? row.writtenAs;

const BUILT_IN: Readonly<Record<BuiltInLintCheck, BuiltIn>> = {
  "no-justification": ({ cells }) =>
    cells.status !== "" && cells.justification === ""
      ? { quotes: [], detail: `The row claims ${cells.status} with an empty justification.` }
      : undefined,

  "effective-on-poor-evidence": ({ cells }) => {
    const grades = cells.quality.split(/[,;/]|\band\b/i).map((grade) => grade.trim());
    const onlyPoor = grades.every((grade) => grade.toLowerCase() === "poor");
    return outcomeOf(cells.status) === "Effective" && cells.quality !== "" && onlyPoor
      ? {
          quotes: [cells.quality],
          detail: "The row claims Effective resting only on Poor evidence.",
        }
      : undefined;
  },

  "inconsistent-term": ({ cells }) => {
    const framework = frameworkOutcomeOf(cells.status);
    const annex = annexOutcomeOf(cells.status);
    // "Not Assessed" is the framework's "Not assessed" in other case, but it is the annex's own
    // word, and ASD's Cloud controls matrix template writes each framework word in title case.
    if (
      cells.status === "" ||
      framework === cells.status ||
      annex === cells.status ||
      (framework !== undefined && titleCase(framework) === cells.status)
    )
      return undefined;
    const outcome = framework ?? annex;
    const where = framework === undefined ? "ASD's annex template" : "the assessment framework";
    return {
      quotes: [cells.status],
      detail:
        outcome === undefined
          ? `${cells.status} is not an outcome in the assessment framework or ASD's annex template.`
          : `${cells.status} is written ${outcome} in ${where}.`,
    };
  },

  "copied-justification": (row, rows) => {
    const text = evenText(row.cells.justification);
    if (text.length < MIN_COPIED) return undefined;
    const original = rows.find((other) => evenText(other.cells.justification) === text);
    // Only another control's row counts: a control written twice says the same thing twice.
    return original === undefined || controlName(original) === controlName(row)
      ? undefined
      : {
          quotes: [row.cells.justification],
          detail: `The same justification is copied from the ${controlName(original)} row.`,
        };
  },

  // A principle row of ASD's annex (GOV-01 and the like) is not a control, so its id is not one.
  "malformed-id": ({ writtenAs, ismId }) =>
    ismId === writtenAs || isIsmPrincipleId(writtenAs)
      ? undefined
      : {
          quotes: [writtenAs],
          detail: `"${writtenAs}" is not a well-formed control id.`,
        },
};

/** A built-in check at a severity, run over every row. */
export const builtInProblems = (
  check: BuiltInLintCheck,
  severity: LintSeverity,
  rows: readonly ControlRow[],
): Problem[] =>
  rows.flatMap((row) => {
    const found = BUILT_IN[check](row, rows);
    return found === undefined ? [] : [{ check, severity, row, ...found }];
  });

/**
 * A firm's check over every row: rows of its outcomes whose cell matches, or does not. A row from a
 * sheet without the check's column is skipped, as the annex sheet `aa export` writes has no
 * evidence column (#225).
 */
export function firmProblems(check: FirmLintCheck, rows: readonly ControlRow[]): Problem[] {
  const pattern = new RegExp(check.pattern, "iu");
  const outcomes = check.outcomes;
  return rows.flatMap((row) => {
    if (!row.mapped.has(check.column)) return [];
    const outcome = outcomeOf(row.cells.status);
    if (outcomes !== undefined && (outcome === undefined || !outcomes.includes(outcome))) {
      return [];
    }
    const cell = row.cells[check.column];
    const matches = cell !== "" && pattern.test(cell);
    if (matches !== (check.when === "matches")) return [];
    return [
      {
        check: check.id,
        severity: check.severity,
        row,
        quotes: cell === "" ? [] : [cell],
        detail: check.message,
      },
    ];
  });
}

import {
  CLASSIFICATION_MARKING,
  CONTROLS_MATRIX_COLUMNS,
  type ControlsMatrixRow,
  definedFields,
  evidenceLocationText,
  fromPromise,
  type Result,
} from "@aa/core";
import { type CellValue, writeXlsx } from "hucre";
import { writeCsv } from "hucre/csv";
import { ANNEX_COLUMNS, annexTable } from "#src/annex.ts";
import type { DecidedControl, DecidedControls } from "#src/decided.ts";

/**
 * The controls matrix (P6-T1, FR-32) in XLSX and CSV, with hucre: one row per decided control,
 * in the columns `ControlsMatrixRow` defines (principle P7). Both views hold the same table: the
 * classification marking (SR-12) and a title above the header row, the marking again below the
 * last row. The XLSX has a second sheet with the same rows in the columns of ASD's System Security
 * Plan Annex Template (#225, `annex.ts`); the CSV holds the matrix alone. Text is written as
 * text, never as a formula. The bytes are returned in memory: the store encrypts them into
 * `exports/` (BUILD-SPEC, boundary 3).
 */

/** Widths, in characters, of the columns that hold more than a word. */
const WIDE: Partial<Record<keyof ControlsMatrixRow, number>> = {
  statement: 60,
  implementation: 50,
  provider: 24,
  methods: 22,
  justification: 60,
  evidence: 50,
  applicability: 16,
  decidedAt: 24,
};
const NARROW = 14;

/** The matrix row of one decided control: its details only as the assessor recorded them. */
export function controlsMatrixRow(row: DecidedControl): ControlsMatrixRow {
  const { control, decision, details } = row;
  const evidence = row.evidence.map(evidenceLocationText).join("\n");
  const methods = details?.methods.join(", ") ?? "";
  return {
    ismId: control.ismId,
    revision: control.revision,
    statement: control.statement,
    applicability: control.applicability.join(", "),
    ...definedFields({
      implementation: details?.implementation,
      responsibility: details?.responsibility,
      provider: details?.provider,
    }),
    ...(methods === "" ? {} : { methods }),
    outcome: row.outcome.outcome,
    ...(row.evidenceQuality === undefined ? {} : { evidenceQuality: row.evidenceQuality }),
    ...(row.justification === undefined ? {} : { justification: row.justification }),
    ...(evidence === "" ? {} : { evidence }),
    decision: decision.action,
    decidedBy: decision.assessor,
    decidedAt: decision.at,
  };
}

const controls = (count: number) => `${count} ${count === 1 ? "control" : "controls"}`;

const title = (decided: DecidedControls): string => {
  const { undecided, rows } = decided;
  const pending =
    undecided.length === 0
      ? ""
      : `; ${controls(undecided.length)} in scope not yet decided left out`;
  return `Controls matrix, ISM ${decided.ismVersion}, ${decided.classification} baseline: assessor decisions only (${controls(rows.length)}${pending})`;
};

/** The whole table both views write: marking, title, blank, header, one row per control, marking. */
export function controlsMatrixTable(decided: DecidedControls): CellValue[][] {
  const marking = [CLASSIFICATION_MARKING[decided.label]];
  return [
    marking,
    [title(decided)],
    [],
    CONTROLS_MATRIX_COLUMNS.map((column) => column.header),
    ...decided.rows.map((row) => {
      const cells = controlsMatrixRow(row);
      return CONTROLS_MATRIX_COLUMNS.map((column) => cells[column.key] ?? null);
    }),
    [],
    marking,
  ];
}

/** Where the header row is (1-based), for the frozen pane. */
const HEADER_ROWS = 4;

/** Cells wrap and sit at the top on both sheets. */
const WRAPPED = { alignment: { wrapText: true, vertical: "top" } } as const;

/**
 * The matrix as an XLSX workbook, with the annex-shaped sheet second; `at` is its modified time,
 * so equal input gives equal bytes.
 */
export function controlsMatrixXlsx(
  decided: DecidedControls,
  at: Temporal.Instant,
): Promise<Result<Uint8Array>> {
  const when = new Date(at.epochMilliseconds);
  return fromPromise(
    writeXlsx({
      properties: { title: "Controls matrix", created: when, modified: when },
      sheets: [
        {
          name: "Controls matrix",
          columns: CONTROLS_MATRIX_COLUMNS.map((column) => ({
            width: WIDE[column.key] ?? NARROW,
            style: WRAPPED,
          })),
          freezePane: { rows: HEADER_ROWS },
          rows: controlsMatrixTable(decided),
        },
        {
          name: "System security plan annex",
          columns: ANNEX_COLUMNS.map(([, width]) => ({ width, style: WRAPPED })),
          freezePane: { rows: HEADER_ROWS },
          rows: annexTable(decided),
        },
      ],
    }),
  );
}

/**
 * The matrix as CSV (RFC 4180, CRLF). A cell that a spreadsheet would read as a formula is
 * written with a leading `'`, so opening the file never runs one.
 */
export const controlsMatrixCsv = (decided: DecidedControls): Uint8Array =>
  new TextEncoder().encode(writeCsv(controlsMatrixTable(decided), { escapeFormulae: true }));

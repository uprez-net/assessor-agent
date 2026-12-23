import { describe, expect, test } from "bun:test";
import { join } from "node:path";
import { unwrap } from "@aa/audit/testing";
import {
  AnnexAssessmentOutcome,
  AnnexImplementationSource,
  AnnexImplementationStatus,
  AnnexResponsibility,
  CONTROLS_MATRIX_COLUMNS,
  ControlsMatrixRow,
} from "@aa/core";
import { readXlsx } from "hucre";
import { parseCsv } from "hucre/csv";
import {
  annexTable,
  controlsMatrixCsv,
  controlsMatrixRow,
  controlsMatrixTable,
  controlsMatrixXlsx,
  type DecidedControls,
  loadDecidedControls,
} from "#src/index.ts";
import { clock, decidedEngagement, source } from "./matrix-support.ts";

/**
 * The cell values of the synthetic engagement's matrix and its annex-shaped sheet, as hucre reads
 * the workbook back. After a deliberate change, regenerate it (`AA_UPDATE_GOLDEN=1 bun test
 * matrix`) and review the diff.
 */
const GOLDEN = join(import.meta.dir, "golden", "controls-matrix.json");

/** The synthetic engagement's decided controls, with the store closed. */
async function decided(): Promise<DecidedControls> {
  const engagement = await decidedEngagement();
  const loaded = unwrap(await loadDecidedControls(engagement.store, source));
  unwrap(await engagement.store.close());
  return loaded;
}

/** The headers of ASD's System Security Plan Annex Template (December 2026), as it writes them. */
const ANNEX_HEADERS = [
  "Guideline",
  "Section",
  "Topic",
  "Identifier",
  "Revision",
  "Updated",
  "NC",
  "OS",
  "P",
  "S",
  "TS",
  "Description",
  "Responsibility",
  "Implementation Status",
  "Implementation Source",
  "Assessment Outcome",
  "Assessment Comments",
];

const cellsOf = async (bytes: Uint8Array) => {
  const workbook = await readXlsx(bytes);
  return workbook.sheets.map((sheet) => ({ name: sheet.name, rows: sheet.rows }));
};

describe("the controls matrix (P6-T1, FR-32)", () => {
  test("its second sheet is in ASD's annex columns and words, marked like the first (#225)", async () => {
    const table = annexTable(await decided());
    expect(table[0]).toEqual(["PROTECTED"]);
    expect(table.at(-1)).toEqual(["PROTECTED"]);
    expect(table[3]).toEqual(ANNEX_HEADERS);
    const lists = [
      [12, AnnexResponsibility.options],
      [13, AnnexImplementationStatus.options],
      [14, AnnexImplementationSource.options],
      [15, AnnexAssessmentOutcome.options],
    ] as const;
    for (const row of table.slice(4, -2)) {
      for (const [column, words] of lists) expect(words).toContain(row[column] as never);
    }
  });

  test("the XLSX reads back as the golden cell values", async () => {
    const xlsx = unwrap(await controlsMatrixXlsx(await decided(), clock.now()));
    const actual = await cellsOf(xlsx);
    if (process.env.AA_UPDATE_GOLDEN === "1")
      await Bun.write(GOLDEN, `${JSON.stringify(actual, null, 2)}\n`);
    expect(actual).toEqual(await Bun.file(GOLDEN).json());
  });

  test("the same decisions and time give the same bytes", async () => {
    const rows = await decided();
    const first = unwrap(await controlsMatrixXlsx(rows, clock.now()));
    const again = unwrap(await controlsMatrixXlsx(await decided(), clock.now()));
    expect(Buffer.from(again).equals(Buffer.from(first))).toBe(true);
  });

  test("the CSV holds the same table, each cell as text", async () => {
    const rows = await decided();
    const csv = new TextDecoder().decode(controlsMatrixCsv(rows));
    const expected = controlsMatrixTable(rows).map((row) =>
      row.length === 0 ? [""] : row.map((cell) => (cell === null ? "" : String(cell))),
    );
    expect(parseCsv(csv)).toEqual(expected);
  });

  test("its columns are ControlsMatrixRow's fields, in order, headed by their descriptions", async () => {
    expect(CONTROLS_MATRIX_COLUMNS.map((column) => column.key)).toEqual(
      Object.keys(ControlsMatrixRow.shape) as (keyof ControlsMatrixRow)[],
    );
    const table = controlsMatrixTable(await decided());
    expect(table[3]).toEqual(CONTROLS_MATRIX_COLUMNS.map((column) => column.header));
  });

  test("every row is a valid ControlsMatrixRow", async () => {
    for (const row of (await decided()).rows) {
      expect(ControlsMatrixRow.safeParse(controlsMatrixRow(row)).success).toBe(true);
    }
  });

  test("is marked with its label at the top and the bottom (SR-12)", async () => {
    const table = controlsMatrixTable(await decided());
    expect(table[0]).toEqual(["PROTECTED"]);
    expect(table.at(-1)).toEqual(["PROTECTED"]);
    expect(String(table[1]?.[0])).toContain(
      "(3 controls; 1 control in scope not yet decided left out)",
    );
  });

  test("text that looks like a formula stays text in both views", async () => {
    const rows = await decided();
    const [first, ...rest] = rows.rows;
    if (first === undefined) throw new Error("no rows");
    const formula = '=HYPERLINK("https://synthetic.invalid")';
    const hostile = { ...rows, rows: [{ ...first, justification: formula }, ...rest] };
    const csv = new TextDecoder().decode(controlsMatrixCsv(hostile));
    expect(csv).toContain(`'${formula.replaceAll('"', '""')}`);
    const xlsx = unwrap(await controlsMatrixXlsx(hostile, clock.now()));
    const sheets = (await readXlsx(xlsx, { sparse: true })).sheets;
    const matrix = sheets[0]?.cells?.get("4,10");
    expect(matrix).toMatchObject({ type: "string", value: formula });
    expect(matrix?.formula).toBeUndefined();
    const annex = sheets[1]?.cells?.get("4,16");
    expect(annex).toMatchObject({ type: "string", value: `${formula}\nProvider: Synthetic Cloud` });
    expect(annex?.formula).toBeUndefined();
  });
});

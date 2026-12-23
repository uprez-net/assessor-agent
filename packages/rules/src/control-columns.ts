import {
  type ColumnMapping,
  ControlColumn,
  hasIsmPrefix,
  type IsmId,
  type MappingState,
  normaliseIsmId,
} from "@aa/core";
import type { RuleDocument, RuleInput } from "#src/input.ts";
import { type TextTable, textTables } from "#src/text-tables.ts";

/**
 * The client's control spreadsheet (the annex, or any controls matrix), whatever its layout:
 * which column holds each field (proposed from the headers, for the assessor to confirm), and
 * each row's cells by field, with its control id in ISM form. FR-42, FR-43 and FR-48 read
 * control sheets only through here.
 */

/** A header in a comparable form: lower case, punctuation as spaces, spaces evened out. */
const headerKey = (header: string): string =>
  header
    .normalize("NFKC")
    .toLowerCase()
    .replace(/[^\p{L}\p{N}]+/gu, " ")
    .trim();

/**
 * The headers each field is known by, exactly, then the words a header naming it contains. The
 * control id column must name a control or the ISM, so a sheet's plain row number is never
 * taken for control ids.
 */
const HEADERS: readonly (readonly [ControlColumn, readonly string[], RegExp])[] = [
  [
    "controlId",
    [
      "control",
      "control id",
      "control identifier",
      "control no",
      "control number",
      "identifier",
      "ism id",
      "ism identifier",
      "ism control",
      "ism control id",
      "ism ref",
    ],
    /\b(?:ism|control) (?:id|identifier|no|number|ref|reference)\b/,
  ],
  ["statement", ["implementation statement", "statement", "implementation"], /\bstatement\b/],
  [
    "justification",
    [
      "justification",
      "rationale",
      "reason",
      "assessor comments",
      "assessor comment",
      "assessment comments",
      "assessment comment",
    ],
    /\bjustif|\brationale\b/,
  ],
  [
    "quality",
    ["evidence quality", "quality", "quality of evidence", "evidence grade", "grade"],
    /\bquality\b|\bgrade\b/,
  ],
  [
    "evidence",
    ["evidence", "evidence reference", "evidence references", "evidence reviewed", "artefacts"],
    /\bevidence\b/,
  ],
  [
    "status",
    [
      "implementation status",
      "status",
      "outcome",
      "compliance",
      "assessment outcome",
      "effectiveness",
    ],
    /\bstatus\b|\boutcome\b/,
  ],
  [
    "title",
    [
      "topic",
      "title",
      "control title",
      "control name",
      "name",
      "description",
      "control description",
    ],
    /\btopic\b|\btitle\b/,
  ],
];

/**
 * Headers that name a control's assessed outcome. ASD's System security plan annex template
 * (December 2026) has both "Implementation Status" (what the system owner decided) and
 * "Assessment Outcome" (the assessor's result); the outcome is the status the rules read, so a
 * sheet with one of these headers takes it for the status column wherever it stands (#225).
 */
const OUTCOME_HEADERS: readonly string[] = ["assessment outcome", "outcome", "effectiveness"];

/**
 * Headers that hold the assessor's justification when no header names one. ASD's Cloud controls
 * matrix template (December 2026) puts it under a plain "Comments" header, the first of two (the
 * second is guidance for consumers); a sheet with a justification header of its own keeps that
 * one, wherever "Comments" stands (#225).
 */
const COMMENT_HEADERS: readonly string[] = ["implementation comments", "comments", "comment"];

/** The field `header` names, if any: an exact known header first, then a telling word. */
function fieldOf(header: string, taken: ReadonlySet<ControlColumn>): ControlColumn | undefined {
  const key = headerKey(header);
  const free = HEADERS.filter(([field]) => !taken.has(field));
  return (
    free.find(([, exact]) => exact.includes(key))?.[0] ??
    free.find(([, , words]) => words.test(key))?.[0]
  );
}

/**
 * The mapping a header row suggests: each field to the first header that names it. The rules
 * read with it until the assessor confirms a mapping (`RuleInput.columnMappings`).
 */
export function proposeColumnMapping(headers: readonly string[]): ColumnMapping {
  const outcome = headers.find((header) => OUTCOME_HEADERS.includes(headerKey(header)));
  const mapping: ColumnMapping = outcome === undefined ? {} : { status: outcome };
  for (const header of headers) {
    if (header === outcome) continue;
    const field = fieldOf(header, new Set(Object.keys(mapping) as ControlColumn[]));
    if (field !== undefined) mapping[field] = header;
  }
  const comments = headers.find((header) => COMMENT_HEADERS.includes(headerKey(header)));
  return mapping.justification === undefined && comments !== undefined
    ? { ...mapping, justification: comments }
    : mapping;
}

/** The index of the header that names the control id column, if any. */
export function controlIdColumn(headers: readonly string[]): number | undefined {
  const header = proposeColumnMapping(headers).controlId;
  return header === undefined ? undefined : headers.indexOf(header);
}

/** One row of a control sheet with a control cell: its cells by field ("" when empty). */
export interface ControlRow {
  readonly path: string;
  /** The page (sheet) of the workbook. */
  readonly sheet: number | undefined;
  /** The control id cell as the row writes it. */
  readonly writtenAs: string;
  /** The control in ISM form, where the cell reads as one. */
  readonly ismId?: IsmId;
  readonly cells: Readonly<Record<ControlColumn, string>>;
  readonly mapping: MappingState;
  /** The fields the sheet's mapping names a column for. */
  readonly mapped: ReadonlySet<ControlColumn>;
}

const lowerKeys = (headers: readonly string[]) => headers.map((header) => header.toLowerCase());

/**
 * The rows of one table read with `mapping` (headers as the sheet writes them), or none when
 * the mapping's control id column is not in it.
 */
function tableRows(table: TextTable, mapping: ColumnMapping, state: MappingState): ControlRow[] {
  const at = (field: ControlColumn) => {
    const header = mapping[field];
    return header === undefined ? -1 : lowerKeys(table.headerCells).indexOf(header.toLowerCase());
  };
  const columns = ControlColumn.options.map((field) => [field, at(field)] as const);
  const mapped = new Set(columns.filter(([, column]) => column !== -1).map(([field]) => field));
  if (!mapped.has("controlId")) return [];
  return table.rows.flatMap((cells) => {
    const byField = Object.fromEntries(
      columns.map(([field, column]) => [field, column === -1 ? "" : (cells[column] ?? "")]),
    ) as Record<ControlColumn, string>;
    const writtenAs = byField.controlId;
    if (writtenAs === "") return [];
    const ismId = normaliseIsmId(writtenAs);
    return [
      {
        path: table.path,
        sheet: table.page,
        writtenAs,
        ...(ismId === undefined ? {} : { ismId }),
        cells: byField,
        mapping: state,
        mapped,
      },
    ];
  });
}

/**
 * Every control row of `document`, table by table: read with the mapping the assessor confirmed
 * for the file, or else with the one each table's headers suggest. A proposed table must give at
 * least one id with the ISM prefix or have an outcome (status) column, so a column of plain
 * numbers alone never makes a control sheet. Matrix lint reads every row of every table, so a
 * later sheet's assessment is checked too (#225).
 */
export function tablesOfControlRows(document: RuleDocument, input: RuleInput): ControlRow[][] {
  const path = document.file.originalPath;
  const confirmed = input.columnMappings?.find((mapping) => mapping.path === path)?.columns;
  if (confirmed !== undefined) {
    const idHeader = confirmed.controlId?.toLowerCase() ?? "";
    return textTables(document, (headers) => headers.includes(idHeader)).map((table) =>
      tableRows(table, confirmed, "confirmed"),
    );
  }
  return textTables(document, (headers) => controlIdColumn(headers) !== undefined).map((table) => {
    const rows = tableRows(table, proposeColumnMapping(table.headerCells), "proposed");
    const prefixed = rows.some((row) => row.ismId !== undefined && hasIsmPrefix(row.writtenAs));
    return prefixed || rows[0]?.mapped.has("status") === true ? rows : [];
  });
}

/**
 * Each control of `document` once, for the client control matrix (FR-42): `aa export` writes each
 * control on the controls matrix sheet and again on the annex sheet, so a control read from one
 * table is not read again from another table of the same file (#225).
 */
export function controlRows(document: RuleDocument, input: RuleInput): ControlRow[] {
  return firstTableWins(tablesOfControlRows(document, input));
}

/**
 * Each control from one table only: the first table that gives it an outcome, else the first with
 * an outcome (status) column, else the first that lists it, so a sheet that only lists controls
 * never hides a sheet that assesses them. A table's own repeats of a control stay.
 */
function firstTableWins(tables: readonly ControlRow[][]): ControlRow[] {
  const nameOf = (row: ControlRow) => row.ismId ?? row.writtenAs;
  const chosen = new Map<string, { index: number; rank: number }>();
  tables.forEach((rows, index) => {
    const ranks = new Map<string, number>();
    for (const row of rows) {
      const rank = row.cells.status !== "" ? 2 : row.mapped.has("status") ? 1 : 0;
      ranks.set(nameOf(row), Math.max(rank, ranks.get(nameOf(row)) ?? 0));
    }
    for (const [name, rank] of ranks) {
      const earlier = chosen.get(name);
      if (earlier === undefined || rank > earlier.rank) chosen.set(name, { index, rank });
    }
  });
  return tables.flatMap((rows, index) =>
    rows.filter((row) => chosen.get(nameOf(row))?.index === index),
  );
}

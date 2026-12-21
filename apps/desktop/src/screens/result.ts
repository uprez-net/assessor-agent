/**
 * How a command's `--json` result is drawn (P14-T5 to T15): a list of records becomes a table,
 * an object's plain fields become facts, and nothing is left out of either; the CLI's own text
 * stays one click away. Pure, so the screens and their tests read the same shape.
 */

export type Row = Readonly<Record<string, unknown>>;

const isRecord = (value: unknown): value is Row =>
  typeof value === "object" && value !== null && !Array.isArray(value);

const isRecordList = (value: unknown): value is Row[] =>
  Array.isArray(value) && value.length > 0 && value.every(isRecord);

/** The records a result lists: the result itself, or the first list of records in it. */
export function rowsOf(data: unknown): Row[] | null {
  return listsOf(data)[0]?.[1] ?? null;
}

/**
 * Every list of records a result holds, with its key ("" for a result that is itself a list),
 * such as `aa gaps`'s register, coverage gaps and drafted requests, each drawn as its own table.
 */
export function listsOf(data: unknown): [string, Row[]][] {
  if (isRecordList(data)) return [["", data]];
  if (!isRecord(data)) return [];
  return Object.entries(data).filter((entry): entry is [string, Row[]] => isRecordList(entry[1]));
}

/** The columns of a list of records: every key, in the order they first appear. */
export function columnsOf(rows: readonly Row[]): string[] {
  const keys = new Set<string>();
  for (const row of rows) for (const key of Object.keys(row)) keys.add(key);
  return [...keys];
}

const MAX_CELL = 160;

/** A value as one line of text. */
export function cellText(value: unknown): string {
  if (value === null || value === undefined) return "";
  if (typeof value === "string") return value;
  if (typeof value === "number" || typeof value === "boolean") return String(value);
  if (Array.isArray(value) && value.length === 0) return "none";
  if (Array.isArray(value) && value.every((item) => typeof item !== "object"))
    return value.join(", ");
  const text = JSON.stringify(value);
  return text.length > MAX_CELL ? `${text.slice(0, MAX_CELL - 1)}…` : text;
}

/** "assessmentDate" as "Assessment date". */
export function labelOf(key: string): string {
  const words = key.replace(/([a-z0-9])([A-Z])/g, "$1 $2").replace(/[_-]+/g, " ");
  return words.charAt(0).toUpperCase() + words.slice(1).toLowerCase();
}

/** An object's fields that are not lists of records, as label and text. */
export function factsOf(data: unknown): [string, string][] {
  if (!isRecord(data)) return [];
  return Object.entries(data)
    .filter(([, value]) => !isRecordList(value))
    .map(([key, value]) => [labelOf(key), cellText(value)]);
}

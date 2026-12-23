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

/** A record as words, such as "provider llama-cpp, model qwen3": never as JSON (#288). */
const recordWords = (record: Row): string =>
  Object.entries(record)
    .map(([key, value]) => `${labelOf(key).toLowerCase()} ${fullText(value)}`)
    .join(", ");

/** A value in words, whole. */
function fullText(value: unknown): string {
  if (value === null || value === undefined) return "";
  if (typeof value === "boolean") return value ? "yes" : "no";
  if (Array.isArray(value)) return value.length === 0 ? "none" : value.map(fullText).join("; ");
  return isRecord(value) ? recordWords(value) : String(value);
}

/** A value as one line of text. */
export function cellText(value: unknown): string {
  if (value === null || value === undefined) return "";
  if (typeof value === "string") return value;
  if (Array.isArray(value) && value.length === 0) return "none";
  if (Array.isArray(value) && value.every((item) => typeof item !== "object"))
    return value.join(", ");
  const text = fullText(value);
  return text.length > MAX_CELL ? `${text.slice(0, MAX_CELL - 1)}…` : text;
}

/** "assessmentDate" as "Assessment date". */
export function labelOf(key: string): string {
  const words = key.replace(/([a-z0-9])([A-Z])/g, "$1 $2").replace(/[_-]+/g, " ");
  return words.charAt(0).toUpperCase() + words.slice(1).toLowerCase();
}

/**
 * An object's fields that are not lists of records, as label and text. A nested object gives a
 * fact per field, named by its path ("Config: chat: provider"), so nothing is cut or left as JSON.
 */
export function factsOf(data: unknown): [string, string][] {
  if (!isRecord(data)) return [];
  return Object.entries(data)
    .filter(([, value]) => !isRecordList(value))
    .flatMap(([key, value]): [string, string][] =>
      isRecord(value) && Object.keys(value).length > 0
        ? nestedFacts(labelOf(key), value)
        : [[labelOf(key), cellText(value)]],
    );
}

const nestedFacts = (path: string, record: Row): [string, string][] =>
  Object.entries(record).flatMap(([key, value]): [string, string][] => {
    const name = `${path}: ${labelOf(key).toLowerCase()}`;
    return isRecord(value) && Object.keys(value).length > 0
      ? nestedFacts(name, value)
      : [[name, fullText(value)]];
  });

/**
 * The data table's pure parts (P14-T4): which rows to draw for a scroll position (so a table of
 * 100,000 rows draws a screenful), and sorting and filtering by column.
 */

export interface RowRange {
  /** The first row drawn. */
  readonly start: number;
  /** One past the last row drawn. */
  readonly end: number;
  /** Space above and below the drawn rows, in pixels, so the scroll bar is true. */
  readonly before: number;
  readonly after: number;
}

/** The rows visible at `scrollTop` in a viewport `height` pixels high, with `overscan` on each side. */
export function visibleRows(
  total: number,
  rowHeight: number,
  scrollTop: number,
  height: number,
  overscan = 8,
): RowRange {
  if (total === 0 || rowHeight <= 0) return { start: 0, end: 0, before: 0, after: 0 };
  const first = Math.floor(Math.max(0, scrollTop) / rowHeight);
  const count = Math.ceil(Math.max(height, rowHeight) / rowHeight);
  const start = Math.max(0, Math.min(total - 1, first - overscan));
  const end = Math.min(total, first + count + overscan);
  return { start, end, before: start * rowHeight, after: (total - end) * rowHeight };
}

export type SortDirection = "ascending" | "descending";

/** A cell's value as the table sorts and filters it. */
export type Cell = string | number | boolean | null | undefined;

const collator = new Intl.Collator(undefined, { numeric: true, sensitivity: "base" });

export function compareCells(a: Cell, b: Cell): number {
  if (a === b) return 0;
  if (a === null || a === undefined) return 1;
  if (b === null || b === undefined) return -1;
  if (typeof a === "number" && typeof b === "number") return a - b;
  return collator.compare(String(a), String(b));
}

/**
 * Where the chosen row is among the rows shown, by its key: -1 when it is filtered out, so nothing
 * acts on a row that is not marked. Until one is chosen, the first row is.
 */
export const chosenPosition = (shown: readonly string[], chosen: string | null): number =>
  chosen === null ? Math.min(0, shown.length - 1) : shown.indexOf(chosen);

/** The row indices that contain every word of `filter`, sorted by `key` in `direction`. */
export function arrangeRows<T>(
  rows: readonly T[],
  cell: (row: T, key: string) => Cell,
  keys: readonly string[],
  filter: string,
  sort: { readonly key: string; readonly direction: SortDirection } | null,
): number[] {
  const words = filter.toLowerCase().split(/\s+/).filter(Boolean);
  const indices = rows
    .map((_, index) => index)
    .filter((index) => {
      if (words.length === 0) return true;
      const row = rows[index] as T;
      const text = keys
        .map((key) => String(cell(row, key) ?? ""))
        .join(" ")
        .toLowerCase();
      return words.every((word) => text.includes(word));
    });
  if (sort === null) return indices;
  const sign = sort.direction === "ascending" ? 1 : -1;
  return indices.sort(
    (a, b) =>
      sign * compareCells(cell(rows[a] as T, sort.key), cell(rows[b] as T, sort.key)) || a - b,
  );
}

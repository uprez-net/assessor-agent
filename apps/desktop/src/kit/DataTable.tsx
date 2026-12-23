import { type ReactNode, useId, useMemo, useRef, useState } from "react";
import {
  arrangeRows,
  type Cell,
  chosenPosition,
  type SortDirection,
  visibleRows,
} from "#src/kit/table.ts";
import { Button } from "#src/ui/button.tsx";
import { Checkbox, Input } from "#src/ui/input.tsx";
import { Popover } from "#src/ui/popover.tsx";

export interface Column<T> {
  readonly key: string;
  readonly label: string;
  /** The value sorted, filtered and copied. */
  readonly value: (row: T) => Cell;
  /** How the cell is drawn; the value as text by default. */
  readonly render?: ((row: T) => ReactNode) | undefined;
  /** Hidden until chosen in the column chooser. */
  readonly hidden?: boolean | undefined;
}

export interface DataTableProps<T> {
  readonly label: string;
  readonly rows: readonly T[];
  readonly columns: readonly Column<T>[];
  readonly rowKey: (row: T) => string;
  readonly onOpen?: ((row: T) => void) | undefined;
  /** The current row's own actions, under the table; by default one button that opens it. */
  readonly rowActions?: ((row: T) => ReactNode) | undefined;
  /** Rows marked, such as the new items after an ingest; said in words too. */
  readonly highlighted?: ((row: T) => boolean) | undefined;
  readonly empty?: ReactNode;
  /** The viewport's height in pixels. */
  readonly height?: number | undefined;
}

const ROW_HEIGHT = 34;

/**
 * A virtualised data table (P14-T4): only a screenful of rows is drawn, so 1,000+ rows scroll
 * smoothly. Sort by a column's header, filter by words, choose the columns, copy a cell, and
 * move with the arrow keys, Home and End; Enter opens a row.
 */
export function DataTable<T>({
  label,
  rows,
  columns,
  rowKey,
  onOpen,
  rowActions,
  highlighted,
  empty,
  height = 420,
}: DataTableProps<T>) {
  const id = useId();
  const [filter, setFilter] = useState("");
  const [sort, setSort] = useState<{ key: string; direction: SortDirection } | null>(null);
  const [shown, setShown] = useState(
    () => new Set(columns.filter((c) => c.hidden !== true).map((c) => c.key)),
  );
  const [scrollTop, setScrollTop] = useState(0);
  const [chosen, setChosen] = useState<string | null>(null);
  const body = useRef<HTMLElement>(null);
  const visible = columns.filter((c) => shown.has(c.key));
  const order = useMemo(
    () =>
      arrangeRows(
        rows,
        (row, key) => columns.find((c) => c.key === key)?.value(row),
        columns.map((c) => c.key),
        filter,
        sort,
      ),
    [rows, columns, filter, sort],
  );
  const rowAt = (position: number): T | undefined => rows[order[position] ?? -1];
  const active = chosenPosition(
    order.map((index) => rowKey(rows[index] as T)),
    chosen,
  );
  const current = rowAt(active);
  const choose = (position: number) => {
    const row = rowAt(position);
    if (row !== undefined) setChosen(rowKey(row));
  };
  const range = visibleRows(order.length, ROW_HEIGHT, scrollTop, height);
  const move = (to: number) => {
    const next = Math.max(0, Math.min(order.length - 1, to));
    choose(next);
    const el = body.current;
    if (el === null) return;
    if (next * ROW_HEIGHT < el.scrollTop) el.scrollTop = next * ROW_HEIGHT;
    if ((next + 1) * ROW_HEIGHT > el.scrollTop + height)
      el.scrollTop = (next + 1) * ROW_HEIGHT - height;
  };
  const openAt = (position: number) => {
    const row = rowAt(position);
    if (row !== undefined) onOpen?.(row);
  };
  const toggleSort = (key: string) =>
    setSort((current) =>
      current?.key !== key
        ? { key, direction: "ascending" }
        : current.direction === "ascending"
          ? { key, direction: "descending" }
          : null,
    );
  return (
    <div>
      <div className="table-tools">
        <label htmlFor={`${id}-filter`} className="visually-hidden">
          Filter the rows
        </label>
        <Input
          id={`${id}-filter`}
          type="search"
          className="w-64"
          placeholder="Filter"
          value={filter}
          onChange={(e) => setFilter(e.target.value)}
        />
        <span role="status" className="table-count">
          {order.length} of {rows.length} rows
        </span>
        <span className="ml-auto">
          <Popover
            label="Columns shown"
            className="min-w-48 px-3.5 py-2"
            trigger={
              <Button variant="ghost" size="sm">
                Columns
              </Button>
            }
          >
            {columns.map((column) => (
              <label key={column.key} className="choice">
                <Checkbox
                  checked={shown.has(column.key)}
                  onChange={(e) =>
                    setShown((was) => {
                      const next = new Set(was);
                      if (e.target.checked) next.add(column.key);
                      else if (next.size > 1) next.delete(column.key);
                      return next;
                    })
                  }
                />
                {column.label}
              </label>
            ))}
          </Popover>
        </span>
      </div>
      {rows.length === 0 && empty !== undefined ? (
        empty
      ) : (
        <>
          <section
            ref={body}
            aria-label={`${label}: arrow keys move, Enter opens`}
            // biome-ignore lint/a11y/noNoninteractiveTabindex: a scrolling region must take keyboard focus (WCAG 2.1.1)
            tabIndex={0}
            className="grid-scroll"
            style={{ height }}
            onScroll={(e) => setScrollTop(e.currentTarget.scrollTop)}
            onKeyDown={(event) => {
              const step = Math.floor(height / ROW_HEIGHT);
              const keys: Record<string, () => void> = {
                ArrowDown: () => move(active + 1),
                ArrowUp: () => move(active - 1),
                PageDown: () => move(active + step),
                PageUp: () => move(active - step),
                Home: () => move(0),
                End: () => move(order.length - 1),
                Enter: () => openAt(active),
              };
              const run = keys[event.key];
              if (run !== undefined) {
                event.preventDefault();
                run();
              }
            }}
            onClick={(event) => {
              const at = positionOf(event.target);
              if (at !== null) choose(at);
            }}
            onDoubleClick={(event) => {
              const at = positionOf(event.target);
              if (at !== null) openAt(at);
            }}
          >
            <table
              aria-label={label}
              aria-rowcount={order.length + 1}
              aria-colcount={visible.length}
              className="data-grid"
              style={{ marginTop: range.before, marginBottom: range.after }}
            >
              <thead>
                <tr aria-rowindex={1}>
                  {visible.map((column) => (
                    <th
                      key={column.key}
                      scope="col"
                      aria-sort={sort?.key === column.key ? sort.direction : "none"}
                    >
                      <button
                        type="button"
                        className="header-button"
                        onClick={() => toggleSort(column.key)}
                      >
                        {column.label}
                        <span className="sort-mark">{sortWords(sort, column.key)}</span>
                      </button>
                    </th>
                  ))}
                </tr>
              </thead>
              <tbody>
                {order.slice(range.start, range.end).map((index, offset) => {
                  const row = rows[index] as T;
                  const position = range.start + offset;
                  const marked = highlighted?.(row) === true;
                  return (
                    <tr
                      key={rowKey(row)}
                      data-position={position}
                      aria-rowindex={position + 2}
                      aria-current={position === active ? "true" : undefined}
                      className={`${position === active ? "is-active" : ""}${marked ? " is-marked" : ""}`}
                      style={{ height: ROW_HEIGHT }}
                    >
                      {visible.map((column, ci) => (
                        <td key={column.key} title={String(column.value(row) ?? "")}>
                          {ci === 0 && marked && <span className="tone-label">New: </span>}
                          {column.render?.(row) ?? String(column.value(row) ?? "")}
                        </td>
                      ))}
                    </tr>
                  );
                })}
              </tbody>
            </table>
          </section>
          {(onOpen !== undefined || rowActions !== undefined) && current !== undefined && (
            <div className="table-foot">
              {rowActions?.(current) ?? (
                <Button variant="secondary" onClick={() => onOpen?.(current)}>
                  Open the selected row
                </Button>
              )}
              <Button
                variant="secondary"
                onClick={() =>
                  void navigator.clipboard?.writeText(
                    visible.map((c) => String(c.value(current) ?? "")).join("\t"),
                  )
                }
              >
                Copy the selected row
              </Button>
            </div>
          )}
        </>
      )}
    </div>
  );
}

/** The row position a click landed on, from the row's data attribute. */
function positionOf(target: EventTarget): number | null {
  if (!(target instanceof Element)) return null;
  const at = target.closest("tr[data-position]")?.getAttribute("data-position");
  return at === null || at === undefined ? null : Number(at);
}

/** The sort said in words beside the mark, so a screen reader and a glance agree. */
export function sortWords(
  sort: { readonly key: string; readonly direction: SortDirection } | null,
  key: string,
): string {
  if (sort?.key !== key) return "";
  return sort.direction === "ascending" ? " ▲ ascending" : " ▼ descending";
}

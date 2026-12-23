import { type ReviewState, shownOutcome, statusLabel } from "@aa/ui/pure";
import { type RefObject, useLayoutEffect, useRef, useState } from "react";
import { Badge, outcomeLook, statusLook } from "#src/kit/Badge.tsx";
import { Icon } from "#src/kit/icons.tsx";
import { visibleRows } from "#src/kit/table.ts";

/** A row's height in rem, so it grows with the text size and rows never overlap (#285). */
const ROW_REM = 3.75;
/** The list's size until it has been measured, in pixels. */
const UNMEASURED = { height: 520, row: 52 };

/** The rows of a list not measured yet, for the review state's first paging step. */
export const LIST_ROWS = Math.floor(UNMEASURED.height / UNMEASURED.row);

/** The list's height and its rows', as the window and the text size make them. */
function useListSize(list: RefObject<HTMLDivElement | null>): typeof UNMEASURED {
  const [size, setSize] = useState(UNMEASURED);
  useLayoutEffect(() => {
    const el = list.current;
    if (el === null) return;
    const measure = () => {
      const rem = Number.parseFloat(getComputedStyle(document.documentElement).fontSize);
      setSize({ height: el.clientHeight, row: Math.round(ROW_REM * rem) });
    };
    measure();
    const observer = new ResizeObserver(measure);
    observer.observe(el);
    return () => observer.disconnect();
  }, [list]);
  return size;
}

/**
 * The control list (P14-T11, #285): ISM id, the shown outcome as a badge and the status, each with
 * an icon and its words (#259), so neither reads by colour alone. It fills the pane's height, keeps
 * the selected row in view, and draws only a screenful, so 1,000+ controls scroll without lag.
 */
export function ControlList({
  state,
  onSelect,
  onRows,
}: {
  state: ReviewState;
  onSelect: (cursor: number) => void;
  /** Told how many whole rows fit, so Page Up and Page Down move by what is on screen. */
  onRows: (rows: number) => void;
}) {
  const [scrollTop, setScrollTop] = useState(0);
  const list = useRef<HTMLDivElement>(null);
  const { height, row } = useListSize(list);
  const range = visibleRows(state.visible.length, row, scrollTop, height);
  useLayoutEffect(() => {
    const el = list.current;
    if (el === null) return;
    const top = state.cursor * row;
    if (top < el.scrollTop) el.scrollTop = top;
    else if (top + row > el.scrollTop + height) el.scrollTop = top + row - height;
  }, [state.cursor, row, height]);
  const rows = Math.floor(height / row);
  useLayoutEffect(() => onRows(rows), [onRows, rows]);
  useLayoutEffect(() => {
    // A focused row that scrolls out of the drawn range is removed; the list takes the focus then,
    // so the review keys keep working.
    if (range.end > 0 && document.activeElement === document.body)
      list.current?.focus({ preventScroll: true });
  }, [range.end]);
  return (
    <div
      ref={list}
      className="review-list"
      tabIndex={-1}
      onScroll={(e) => setScrollTop(e.currentTarget.scrollTop)}
    >
      <ul aria-label="Controls" style={{ paddingTop: range.before, paddingBottom: range.after }}>
        {state.visible.slice(range.start, range.end).map((index, offset) => {
          const item = state.items[index];
          if (item === undefined) return null;
          const position = range.start + offset;
          return (
            <li key={item.control.ismId}>
              <button
                type="button"
                className="review-row"
                aria-current={position === state.cursor ? "true" : undefined}
                style={{ height: row }}
                onClick={() => onSelect(position)}
              >
                <span className="review-id">{item.control.ismId}</span>
                <OutcomeBadge outcome={shownOutcome(item)} />
                <StatusText status={statusLabel(item)} />
              </button>
            </li>
          );
        })}
      </ul>
    </div>
  );
}

/** A control's review status: its icon and always its words, quieter than the outcome's badge. */
export function StatusText({ status }: { status: string }) {
  return (
    <span className="review-status">
      <Icon name={statusLook(status).icon} />
      {status}
    </span>
  );
}

/** A control's outcome as a badge, or "No outcome yet". */
export function OutcomeBadge({ outcome }: { outcome: string | undefined }) {
  if (outcome === undefined) return <Badge tone="neutral">No outcome yet</Badge>;
  const look = outcomeLook(outcome);
  return (
    <Badge tone={look.tone} icon={look.icon}>
      {outcome}
    </Badge>
  );
}

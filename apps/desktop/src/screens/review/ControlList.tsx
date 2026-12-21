import { type ReviewState, shownOutcome, statusLabel } from "@aa/ui/pure";
import { useState } from "react";
import { visibleRows } from "#src/kit/table.ts";

const ROW = 52;
const HEIGHT = 520;

/** How many rows of the list fit, for the review state's paging. */
export const LIST_ROWS = Math.floor(HEIGHT / ROW);

/**
 * The control list (P14-T11): ISM id, a line of the statement, the shown outcome and a status that
 * reads without colour. Only a screenful is drawn, so 1,000+ controls scroll without lag.
 */
export function ControlList({
  state,
  onSelect,
}: {
  state: ReviewState;
  onSelect: (cursor: number) => void;
}) {
  const [scrollTop, setScrollTop] = useState(0);
  const range = visibleRows(state.visible.length, ROW, scrollTop, HEIGHT);
  return (
    <div
      className="review-list"
      style={{ height: HEIGHT }}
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
                style={{ height: ROW }}
                onClick={() => onSelect(position)}
              >
                <span className="review-id">{item.control.ismId}</span>
                <span className="review-status">{statusLabel(item)}</span>
                <span className="review-outcome">{shownOutcome(item) ?? "No outcome yet"}</span>
              </button>
            </li>
          );
        })}
      </ul>
    </div>
  );
}

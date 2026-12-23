import { glossaryEntry } from "@aa/ui/pure";
import {
  cloneElement,
  type KeyboardEvent,
  type ReactElement,
  type ReactNode,
  useContext,
  useId,
  useState,
} from "react";
import { Icon } from "#src/kit/icons.tsx";
import { AppContext } from "#src/shell/context.ts";
import { Button } from "#src/ui/button.tsx";

/**
 * In-place help (#258): a tooltip for short words on hover and keyboard focus, and an info button
 * for longer help with a way into the glossary. Neither is ever the only place a fact lives: the
 * words they show are also said on the screen or in the glossary.
 */

/** What makes a tooltip or popover show or hide: pointer, focus, Esc. */
export type HelpEvent = "enter" | "leave" | "focus" | "blur" | "escape" | "toggle";

/** Whether a tooltip shows after an event. Esc and leaving close it; hover and focus open it. */
export function nextOpen(open: boolean, event: HelpEvent): boolean {
  switch (event) {
    case "enter":
    case "focus":
      return true;
    case "toggle":
      return !open;
    default:
      return false;
  }
}

/**
 * Short words for the control it wraps, shown on hover and on keyboard focus, closed by Esc, and
 * tied to the control with `aria-describedby` so a screen reader says them too.
 */
export function Tooltip({
  text,
  children,
}: {
  text: string;
  children: ReactElement<TooltipTarget>;
}) {
  const id = useId();
  const [open, setOpen] = useState(false);
  const on = (event: HelpEvent) => setOpen((was) => nextOpen(was, event));
  return (
    // Hover is tracked on the anchor, which holds the control and the tooltip, so the tooltip stays
    // open while the pointer moves onto it (WCAG 2.2, 1.4.13). The control inside takes focus.
    // biome-ignore lint/a11y/noStaticElementInteractions: hover only; the control takes focus
    <span
      className="tooltip-anchor"
      onMouseEnter={() => on("enter")}
      onMouseLeave={() => on("leave")}
    >
      {cloneElement(children, {
        "aria-describedby": id,
        onFocus: () => on("focus"),
        onBlur: () => on("blur"),
        onKeyDown: (event: KeyboardEvent) => {
          if (event.key === "Escape" && open) {
            event.stopPropagation();
            on("escape");
          }
        },
      })}
      <span role="tooltip" id={id} className="tooltip" hidden={!open}>
        {text}
      </span>
    </span>
  );
}

/** The props a tooltip adds to the control it wraps. */
interface TooltipTarget {
  "aria-describedby"?: string;
  onFocus?: () => void;
  onBlur?: () => void;
  onKeyDown?: (event: KeyboardEvent) => void;
}

/**
 * An info button: a small "i" that opens a popover with longer help, and, when the help names a
 * glossary term, a link that opens the glossary at that term. Esc or the button closes it.
 */
export function InfoButton({
  topic,
  children,
  term,
}: {
  /** What the help is about, said in the button's name: "About {topic}". */
  topic: string;
  /** What to say first; left out, the glossary entry alone explains. */
  children?: ReactNode;
  /** A glossary id (`@aa/ui`'s GLOSSARY) to offer as "What is …?". */
  term?: string;
}) {
  const id = useId();
  const [open, setOpen] = useState(false);
  const app = useContext(AppContext);
  const entry = term === undefined ? undefined : glossaryEntry(term);
  const closeOnEscape = (event: KeyboardEvent) => {
    if (event.key === "Escape" && open) {
      event.stopPropagation();
      setOpen(false);
    }
  };
  return (
    <span className="info">
      <button
        type="button"
        className="info-button"
        aria-label={`About ${topic}`}
        aria-expanded={open}
        aria-controls={id}
        onKeyDown={closeOnEscape}
        onClick={() => setOpen((was) => nextOpen(was, "toggle"))}
      >
        <Icon name="info" />
      </button>
      <span id={id} className="info-popover" role="note" hidden={!open}>
        {children !== undefined && <span className="info-text">{children}</span>}
        {entry !== undefined && (
          <span className="info-term">
            <strong>{entry.term}:</strong> {entry.means}
          </span>
        )}
        {entry !== undefined && app !== null && (
          <Button
            variant="link"
            size="inline"
            onKeyDown={closeOnEscape}
            onClick={() => {
              setOpen(false);
              app.openDialog({ kind: "glossary", term: entry.id });
            }}
          >
            <Icon name="glossary" /> Open the glossary
          </Button>
        )}
      </span>
    </span>
  );
}

import type { KeyPress } from "@aa/ui/pure";

/**
 * A key in the window as the review screen's own key handling reads it (P14-T11), so every key
 * of the terminal app's review screen does the same here: arrows, j/k, Page Up and Down, Home and
 * End, g/G, a, e, r, d, f, o, [ and ], ?, q, Enter, Esc and Backspace.
 */
export function keyPressOf(event: {
  readonly key: string;
  readonly ctrlKey?: boolean;
  readonly metaKey?: boolean;
  readonly altKey?: boolean;
}): KeyPress | null {
  if (event.ctrlKey === true || event.metaKey === true || event.altKey === true) return null;
  switch (event.key) {
    case "ArrowUp":
      return { input: "", up: true };
    case "ArrowDown":
      return { input: "", down: true };
    case "PageUp":
      return { input: "", pageUp: true };
    case "PageDown":
      return { input: "", pageDown: true };
    case "Home":
      return { input: "", home: true };
    case "End":
      return { input: "", end: true };
    case "Enter":
      return { input: "", enter: true };
    case "Escape":
      return { input: "", escape: true };
    case "Backspace":
      return { input: "", backspace: true };
    default:
      return event.key.length === 1 ? { input: event.key } : null;
  }
}

/** True when a key went to a text field: it types there, and is not a review key. */
export const typedIntoField = (target: EventTarget | null): boolean =>
  target instanceof HTMLElement &&
  (target.tagName === "INPUT" || target.tagName === "TEXTAREA" || target.tagName === "SELECT");

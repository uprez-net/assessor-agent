import type { KeyHelp } from "@aa/ui/pure";

/** The desktop app's own keys, beside the terminal app's `KEYMAP` (P14-T15). */
export const DESKTOP_KEYS: readonly KeyHelp[] = [
  { keys: "Ctrl-K or Cmd-K", does: "Open the command palette: every action" },
  { keys: "Ctrl-Shift-L or Cmd-Shift-L", does: "Lock the engagement" },
  { keys: "Ctrl-Q or Cmd-Q", does: "Lock and quit" },
  { keys: "F1", does: "Help and shortcuts" },
  { keys: "Esc", does: "Close a dialog, or cancel a question" },
  { keys: "Tab, Shift-Tab", does: "Move between controls" },
];

/** The palette's shortcut as this computer's keyboard shows it. */
export const paletteKeyLabel = (platform: string): string =>
  /^mac/i.test(platform) ? "⌘ K" : "Ctrl K";

/** True for the palette's shortcut: Ctrl-K, or Cmd-K on a Mac. */
export const isPaletteKey = (event: Pick<KeyboardEvent, "key" | "ctrlKey" | "metaKey">): boolean =>
  event.key.toLowerCase() === "k" && (event.ctrlKey || event.metaKey);

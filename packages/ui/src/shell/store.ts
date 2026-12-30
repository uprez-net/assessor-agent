import type { DialogAnswer, Entry, NewDialog, NewEntry, ShellState } from "#src/shell/types.ts";

/** The most entries kept: older ones drop off the top, so a long session stays light (P6). */
export const MAX_ENTRIES = 400;

/** The app's state, kept in memory only; the CLI writes it and the screen redraws on each change. */
export interface ShellStore {
  get(): ShellState;
  set(change: Partial<ShellState> | ((state: ShellState) => Partial<ShellState>)): void;
  /** Adds a block to the conversation and returns its id. */
  append(entry: NewEntry): number;
  /** Drops every block: on lock, on Ctrl-L and when the engagement changes. */
  clear(): void;
  /**
   * Shows `dialog` and resolves with the assessor's answer (or a cancel). One dialog at a time:
   * a second waits until the first is answered. Once `closed`, every question is a cancel.
   */
  ask(dialog: NewDialog): Promise<DialogAnswer>;
  /** Answers the dialog showing, if its id matches. */
  answer(dialogId: number, answer: DialogAnswer): void;
  /** Cancels the dialog showing and every one waiting, such as when the idle lock fires. */
  cancelDialogs(): void;
  subscribe(listener: () => void): () => void;
}

export const emptyState = (): ShellState => ({
  header: { title: "aa", segments: [] },
  entries: [],
  busy: null,
  dialog: null,
  actions: [],
  placeholder: null,
  lockAt: null,
  view: { kind: "main" },
  closed: false,
});

interface Pending {
  readonly dialog: NewDialog;
  readonly resolve: (answer: DialogAnswer) => void;
}

const counter = () => {
  let last = 0;
  return () => ++last;
};

/** `nextId` numbers its entries and dialogs: stores drawn as one share it. */
export function createShellStore(
  initial: Partial<ShellState> = {},
  nextId: () => number = counter(),
): ShellStore {
  let state: ShellState = { ...emptyState(), ...initial };
  const listeners = new Set<() => void>();
  const queue: Pending[] = [];
  let showing: { readonly id: number; readonly resolve: (answer: DialogAnswer) => void } | null =
    null;

  const set: ShellStore["set"] = (change) => {
    const patch = typeof change === "function" ? change(state) : change;
    state = { ...state, ...patch };
    for (const listener of listeners) listener();
  };

  const showNext = () => {
    const next = queue.shift();
    if (next === undefined) {
      showing = null;
      set({ dialog: null });
      return;
    }
    const id = nextId();
    showing = { id, resolve: next.resolve };
    set({ dialog: { ...next.dialog, id } as ShellState["dialog"] });
  };

  return {
    get: () => state,
    set,
    append(entry) {
      const id = nextId();
      set((s) => ({ entries: [...s.entries, { ...entry, id } as Entry].slice(-MAX_ENTRIES) }));
      return id;
    },
    clear: () => set({ entries: [] }),
    ask(dialog) {
      if (state.closed) return Promise.resolve({ ok: false });
      return new Promise((resolve) => {
        queue.push({ dialog, resolve });
        if (showing === null) showNext();
      });
    },
    answer(dialogId, answer) {
      if (showing === null || showing.id !== dialogId) return;
      const { resolve } = showing;
      showNext();
      resolve(answer);
    },
    cancelDialogs() {
      const waiting = queue.splice(0);
      const current = showing;
      showing = null;
      set({ dialog: null });
      current?.resolve({ ok: false });
      for (const pending of waiting) pending.resolve({ ok: false });
    },
    subscribe(listener) {
      listeners.add(listener);
      return () => listeners.delete(listener);
    },
  };
}

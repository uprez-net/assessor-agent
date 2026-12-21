import type { ActionSpec, FieldChoice, FieldSpec, FieldValue, FieldValues } from "@aa/core";
import type { ReviewScreenProps } from "#src/review/ReviewScreen.tsx";

/**
 * What the interactive app (`aa tui`, P12) shows and hands back. The app is pure: the CLI keeps
 * a `ShellStore` (store.ts) with everything below and reacts to what the assessor does through a
 * `ShellController`. Nothing here is written to disk; every text shown is made terminal-safe by
 * the CLI before it reaches the store.
 */

/** How a line reads: plain, or coloured for its meaning (colour only when the terminal has it). */
export type Tone = "plain" | "accent" | "info" | "success" | "warning" | "error" | "muted";

/** One fact in the header bar, such as the chat model in use. */
export interface HeaderSegment {
  readonly label: string;
  readonly value: string;
  readonly tone?: Tone | undefined;
}

export interface ShellHeader {
  /** The first words, such as the engagement's id. */
  readonly title: string;
  readonly segments: readonly HeaderSegment[];
}

/** One verified quote under an answer, with the file it is in. */
export interface Citation {
  readonly file: string;
  readonly quote: string;
}

/** One block of the conversation. */
export type Entry =
  | { readonly id: number; readonly kind: "user"; readonly text: string }
  | {
      readonly id: number;
      readonly kind: "answer";
      readonly text: string;
      readonly citations: readonly Citation[];
      /** Who answered and from what, such as the model and the number of spans. */
      readonly by: string;
    }
  | {
      readonly id: number;
      readonly kind: "output";
      readonly title: string;
      readonly text: string;
      readonly tone: Tone;
    }
  | { readonly id: number; readonly kind: "notice"; readonly text: string; readonly tone: Tone };

/** An entry before the store numbers it. */
export type NewEntry = Entry extends infer E ? (E extends Entry ? Omit<E, "id"> : never) : never;

export type StepState = "pending" | "active" | "done" | "failed";

/** One stage of the work in hand, such as "Checking every quote against its source". */
export interface BusyStep {
  readonly label: string;
  readonly state: StepState;
  /** Milliseconds since the epoch, from the app's clock. */
  readonly startedAt?: number | undefined;
  readonly endedAt?: number | undefined;
}

/** The work in hand: shown under the conversation with a spinner and timers. */
export interface Busy {
  readonly title: string;
  readonly steps: readonly BusyStep[];
  readonly startedAt: number;
  /** True when Esc stops it (ingest); otherwise the work runs to its end. */
  readonly cancellable: boolean;
  readonly progress?: { readonly done: number; readonly total: number } | undefined;
}

/**
 * The choices, fields and filled forms of the app's forms and dialogs: defined once in
 * `packages/core`, which the desktop app (P14) shares.
 */
export type { FieldSpec, FieldValue, FieldValues } from "@aa/core";
/** One choice of a select dialog or field. */
export type Choice = FieldChoice;

/** A question the work in hand asks the assessor, shown in place of the input box. */
export type Dialog =
  | {
      readonly id: number;
      readonly kind: "text";
      readonly title: string;
      readonly message?: string | undefined;
      readonly initial?: string | undefined;
      /** Masked input, for a passphrase, a recovery code or an API key: never shown or kept. */
      readonly mask?: boolean | undefined;
      readonly placeholder?: string | undefined;
      /** A message when the answer is refused, or undefined to accept it. */
      readonly validate?: ((value: string) => string | undefined) | undefined;
    }
  | {
      readonly id: number;
      readonly kind: "select";
      readonly title: string;
      readonly message?: string | undefined;
      readonly choices: readonly Choice[];
      readonly initial?: string | undefined;
      /** A label for an extra choice that lets the assessor type a value of their own. */
      readonly custom?: string | undefined;
    }
  | {
      readonly id: number;
      readonly kind: "confirm";
      readonly title: string;
      readonly message: string;
      readonly initial?: boolean | undefined;
      /** Shown in the warning colour: the step cannot be undone or sends data away. */
      readonly danger?: boolean | undefined;
    }
  | {
      readonly id: number;
      readonly kind: "form";
      readonly title: string;
      readonly message?: string | undefined;
      readonly fields: readonly FieldSpec[];
      readonly submitLabel?: string | undefined;
    };

/** A dialog before the store numbers it. */
export type NewDialog = Dialog extends infer D ? (D extends Dialog ? Omit<D, "id"> : never) : never;

/** The assessor's answer to a dialog: its value, or a cancel (Esc). */
export type DialogAnswer =
  { readonly ok: true; readonly value: FieldValue | FieldValues } | { readonly ok: false };

/** One thing the assessor can do: a palette entry, a slash command and, with fields, a form. */
export type { ActionSpec } from "@aa/core";

/** What fills the screen: the conversation, or the review screen shown inside the app. */
export type ShellView =
  | { readonly kind: "main" }
  | { readonly kind: "review"; readonly props: Omit<ReviewScreenProps, "onQuit"> };

/** Everything the app shows; the CLI changes it through the store. */
export interface ShellState {
  readonly header: ShellHeader;
  readonly entries: readonly Entry[];
  readonly busy: Busy | null;
  readonly dialog: Dialog | null;
  readonly actions: readonly ActionSpec[];
  /** The input box's grey text when empty; null when there is nothing to type to yet. */
  readonly placeholder: string | null;
  /** When the idle lock fires, in milliseconds since the epoch; null with no engagement open. */
  readonly lockAt: number | null;
  readonly view: ShellView;
  /** Set when the app should close. */
  readonly closed: boolean;
}

/** What the assessor does, handed to the CLI. Each returns at once; results come through the store. */
export interface ShellController {
  /** Plain text typed in the input box: a question for the model. */
  submit(text: string): void;
  /** An action, from the palette, a slash command, a shortcut or a filled form. */
  invoke(actionId: string, values: FieldValues): void;
  answer(dialogId: number, answer: DialogAnswer): void;
  /** Esc while cancellable work runs. */
  cancel(): void;
  /** Any key: the idle lock's wait starts again. */
  activity(): void;
  /** Ctrl-D, or Ctrl-C twice. */
  quit(): void;
  /** The review screen was closed (q): back to the conversation. */
  closeView(): void;
}

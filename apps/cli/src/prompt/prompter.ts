import { aaError, err, type Result } from "@aa/core";

/** One choice of a `select` prompt. */
export interface Choice<T extends string> {
  readonly value: T;
  readonly label: string;
  /** A short, dimmer note beside the label: what choosing it means. */
  readonly hint?: string;
  /** Short tags beside the label, such as a model's kind or "loaded" (#265). */
  readonly badges?: readonly string[];
}

/**
 * What the commands ask the assessor at the terminal. The clack adapter (clack.ts) is wired in
 * the binary; tests script the answers. Every answer is a `Result`: a prompt cancelled with
 * Ctrl-C, or one asked with no terminal, is an error, never a default taken silently.
 */
export interface Prompter {
  /** True when there is a terminal to ask on; commands then ask for what no flag gave. */
  readonly interactive: boolean;
  /** Every question may carry `help`: a sentence or two under it saying why it is asked. */
  text(options: {
    readonly message: string;
    readonly help?: string;
    readonly defaultValue?: string;
    /** A message to show when the answer is refused, or undefined to accept it. */
    readonly validate?: (value: string) => string | undefined;
  }): Promise<Result<string>>;
  select<T extends string>(options: {
    readonly message: string;
    readonly help?: string;
    readonly choices: readonly Choice<T>[];
    readonly initialValue?: T;
  }): Promise<Result<T>>;
  /** Masked input, for a passphrase or a recovery code; the answer is never echoed. */
  password(options: { readonly message: string; readonly help?: string }): Promise<Result<string>>;
  confirm(options: {
    readonly message: string;
    readonly help?: string;
    readonly initialValue?: boolean;
    /** The answer sends data away or cannot be undone: shown in the warning colour where it can be. */
    readonly danger?: boolean;
  }): Promise<Result<boolean>>;
}

export const CANCELLED = aaError("USER_INVALID_ARGUMENT", "Cancelled at the prompt");
export const NO_TERMINAL = aaError(
  "USER_INVALID_ARGUMENT",
  "This needs an answer and there is no terminal to ask on; give it as an option",
);

const refuse = () => Promise.resolve(err(NO_TERMINAL));

/** The prompter when stdin or stderr is not a terminal: every question is NO_TERMINAL. */
export const nonInteractivePrompter: Prompter = {
  interactive: false,
  text: refuse,
  select: refuse,
  password: refuse,
  confirm: refuse,
};

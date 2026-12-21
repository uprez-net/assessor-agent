import { ok } from "@aa/core";
import { SECRET_PROMPTS } from "#src/engagement/secrets.ts";
import { API_KEY_PROMPT } from "#src/model/choice.ts";
import type { Prompter } from "#src/prompt/prompter.ts";

/** The secrets a desktop request can carry, each sent once and used for its own prompts only. */
export type SecretKind = "passphrase" | "recovery" | "apiKey";

/** Which secret each masked prompt of the CLI asks for. */
const KIND_OF_PROMPT: ReadonlyMap<string, SecretKind> = new Map([
  [SECRET_PROMPTS.passphrase, "passphrase"],
  [SECRET_PROMPTS.newPassphrase, "passphrase"],
  [SECRET_PROMPTS.repeatPassphrase, "passphrase"],
  [SECRET_PROMPTS.recoveryCode, "recovery"],
  [API_KEY_PROMPT, "apiKey"],
]);

/** The secrets and answers of the request in hand: held in memory until it ends, then dropped. */
export interface SecretBox {
  /** Holds `value` for the prompts that ask for `kind`, until `clear`. */
  hold(kind: SecretKind, value: string | undefined): void;
  /** Answers the yes or no question `message` with `value`: the app asked it in its own form. */
  answer(message: string, value: boolean): void;
  clear(): void;
}

/**
 * A prompter that answers the CLI's masked prompts from the secrets the request carried (P14-T2:
 * a passphrase, recovery code or API key arrives once, in the request that needs it) and asks the
 * app for everything else through `prompter`. A new passphrase is asked twice by the CLI; both
 * prompts take the one the app sent, so the CLI's own checks (length, match) still run.
 */
export function secretPrompter(prompter: Prompter): Prompter & SecretBox {
  const held = new Map<SecretKind, string>();
  const answered = new Map<string, boolean>();
  return {
    interactive: prompter.interactive,
    text: (options) => prompter.text(options),
    select: (options) => prompter.select(options),
    confirm(options) {
      const value = answered.get(options.message);
      return value === undefined ? prompter.confirm(options) : Promise.resolve(ok(value));
    },
    password(options) {
      const kind = KIND_OF_PROMPT.get(options.message);
      const value = kind === undefined ? undefined : held.get(kind);
      return value === undefined ? prompter.password(options) : Promise.resolve(ok(value));
    },
    hold(kind, value) {
      if (value === undefined) held.delete(kind);
      else held.set(kind, value);
    },
    answer: (message, value) => void answered.set(message, value),
    clear() {
      held.clear();
      answered.clear();
    },
  };
}

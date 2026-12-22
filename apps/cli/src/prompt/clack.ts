import { err, ok, type Result } from "@aa/core";
import { autocomplete, confirm, isCancel, password, select, text } from "@clack/prompts";
import {
  CANCELLED,
  type Choice,
  nonInteractivePrompter,
  type Prompter,
} from "#src/prompt/prompter.ts";

/** Prompts draw on stderr, so `--json` output on stdout stays one document. */
const io = { input: process.stdin, output: process.stderr } as const;

/** The question, with its help on the lines under it. */
const asked = (message: string, help: string | undefined): string =>
  help === undefined ? message : `${message}\n${help}`;

/** Lists longer than this are searched as the assessor types, ten rows shown at a time. */
const SEARCH_FROM = 10;

/** A choice as clack draws it: its badges in brackets before the hint, so they filter too. */
function clackOption({ value, label, hint, badges }: Choice<string>) {
  const note = [...(badges ?? []).map((badge) => `[${badge}]`), ...(hint ? [hint] : [])].join(" ");
  return { value, label, ...(note === "" ? {} : { hint: note }) };
}

const settle = <T>(answer: T): Result<Exclude<T, symbol>> =>
  isCancel(answer) ? err(CANCELLED) : ok(answer as Exclude<T, symbol>);

/**
 * The `aa init` wizard and the unlock prompts, drawn with @clack/prompts (Package decisions).
 * With no terminal on stdin or stderr, nothing is asked: see `nonInteractivePrompter`.
 */
export function clackPrompter(isTerminal: boolean): Prompter {
  if (!isTerminal) return nonInteractivePrompter;
  return {
    interactive: true,
    text: async (options) =>
      settle(
        await text({
          ...io,
          message: asked(options.message, options.help),
          ...(options.defaultValue === undefined
            ? {}
            : { defaultValue: options.defaultValue, placeholder: options.defaultValue }),
          ...(options.validate === undefined
            ? {}
            : { validate: (value) => options.validate?.(value ?? options.defaultValue ?? "") }),
        }),
      ),
    async select(options) {
      const shown = {
        ...io,
        message: asked(options.message, options.help),
        options: options.choices.map(clackOption),
        ...(options.initialValue === undefined ? {} : { initialValue: options.initialValue }),
      };
      // A long list, such as the models a provider offers, is filtered by typing.
      const picked = settle(
        options.choices.length > SEARCH_FROM
          ? await autocomplete<string>({ ...shown, maxItems: SEARCH_FROM })
          : await select<string>(shown),
      );
      if (!picked.ok) return picked;
      const choice = options.choices.find(({ value }) => value === picked.value);
      return choice === undefined ? err(CANCELLED) : ok(choice.value);
    },
    password: async (options) =>
      settle(await password({ ...io, message: asked(options.message, options.help) })),
    confirm: async (options) =>
      settle(
        await confirm({
          ...io,
          message: asked(options.message, options.help),
          initialValue: options.initialValue ?? true,
        }),
      ),
  };
}

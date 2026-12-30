import { aaError, err, type IsmId, type IsmVersion, ok, type Result } from "@aa/core";
import type { FieldSpec, FieldValues } from "@aa/ui";
import { releaseChoices } from "@aa/ui/pure";
import { InvalidArgumentError } from "@commander-js/extra-typings";
import { addIsmId, PARALLEL_HELP, parseParallel } from "#src/options.ts";
import type { CommandDeps } from "#src/program.ts";
import { textOf } from "#src/tui/action.ts";

/**
 * A form field read with the CLI's own option parser, so `aa rfi add --due` and the form's Due
 * field take and refuse the same values. Empty is undefined.
 */
export function parsedField<T>(
  values: FieldValues,
  name: string,
  label: string,
  parse: (value: string) => T,
): Result<T | undefined> {
  const value = textOf(values, name);
  if (value === "") return ok(undefined);
  try {
    return ok(parse(value));
  } catch (error) {
    if (!(error instanceof InvalidArgumentError)) throw error;
    return err(aaError("USER_INVALID_ARGUMENT", `${label}: ${error.message}`));
  }
}

/** A field that must have a value. */
export function requiredField<T>(
  values: FieldValues,
  name: string,
  label: string,
  parse: (value: string) => T,
): Result<T> {
  const parsed = parsedField(values, name, label, parse);
  if (!parsed.ok) return parsed;
  return parsed.value === undefined
    ? err(aaError("USER_INVALID_ARGUMENT", `${label}: give a value`))
    : ok(parsed.value);
}

/** ISM ids typed into one field, separated by commas or spaces: `--control` given once for each. */
export const parseControls = (value: string): IsmId[] =>
  value
    .split(/[\s,]+/)
    .filter((word) => word !== "")
    .reduce<IsmId[] | undefined>((ids, word) => addIsmId(word, ids), undefined) ?? [];

/** The text field every form that takes controls has. */
export const controlsField = (label: string, hint: string): FieldSpec => ({
  kind: "text",
  name: "controls",
  label,
  placeholder: "ISM-1234, ISM-1690",
  hint,
});

/**
 * The field that asks for an ISM release: a list of `releases`, the newest chosen (#304). With
 * none to offer it says `none`, or, in a build that bundles no release, takes a typed one.
 */
export function releaseField(
  name: string,
  label: string,
  releases: readonly IsmVersion[],
  none?: string,
): FieldSpec {
  const newest = releases.at(-1);
  if (newest !== undefined) {
    return { kind: "select", name, label, choices: releaseChoices(releases), initial: newest };
  }
  if (none !== undefined) {
    return { kind: "select", name, label, choices: [{ value: "", label: none }], initial: "" };
  }
  return { kind: "text", name, label, placeholder: "newest bundled", hint: "YYYY.MM" };
}

/** The `--parallel` field of every form whose work calls a model (BUILD-SPEC, Concurrency). */
export const parallelField: FieldSpec = {
  kind: "text",
  name: "parallel",
  label: "Model requests at once",
  placeholder: "1",
  hint: PARALLEL_HELP,
};

/** `deps` for one run with the form's `--parallel`, or why the field was refused. */
export function withParallel(deps: CommandDeps, values: FieldValues): Result<CommandDeps> {
  const parallel = parsedField(values, "parallel", parallelField.label, parseParallel);
  return parallel.ok ? ok({ ...deps, parallel: parallel.value }) : parallel;
}

/** The field of a file the CLI writes: its extension picks the format. */
export const outField = (label: string, hint: string, required = false): FieldSpec => ({
  kind: "text",
  name: "out",
  label,
  hint,
  required,
});

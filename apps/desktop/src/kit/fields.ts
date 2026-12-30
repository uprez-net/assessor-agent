import { type FieldSpec, type FieldValues, IsmId, MAX_SEARCH_HITS, PlainDate } from "@aa/core";
import { formState, formValues } from "@aa/ui/pure";

/**
 * What a generated form needs beyond the action's field specs (P14-T4): which text fields are
 * paths (with a Browse button and which native dialog), and the inline check each field gets
 * before the request is sent. The checks use the same schemas the CLI parses with (`PlainDate`,
 * `IsmId`, the search limit); the sidecar still checks every value with the CLI's own parser.
 */

/** Which native dialog a path field opens. */
export type PathKind = "open-file" | "open-folder" | "open-any" | "save-file" | "new-folder";

/** Text fields that hold a path, by name: the actions' own field names. */
const PATH_FIELDS: Readonly<Record<string, PathKind>> = {
  path: "open-any",
  from: "open-file",
  folder: "open-folder",
  out: "save-file",
  expectedDocuments: "open-file",
  scope: "open-file",
  columnMappings: "open-file",
  lintRules: "open-file",
  houseStyle: "open-file",
  interviews: "open-file",
  justifications: "open-file",
};

/** The dialog a text field opens, or undefined when it is not a path. */
export const pathKindOf = (field: FieldSpec): PathKind | undefined =>
  field.kind === "text" ? PATH_FIELDS[field.name] : undefined;

const DATE_FIELDS = new Set(["due", "raised", "on", "asOf", "assessmentDate"]);
const CONTROLS_FIELDS = new Set(["controls", "control"]);

/** A date as YYYY-MM-DD, the CLI's format. */
export const isDate = (text: string): boolean => PlainDate.safeParse(text).success;

/** ISM ids typed into one field, separated by commas or spaces. */
export const controlIds = (text: string): string[] =>
  text
    .split(/[\s,]+/)
    .filter((word) => word !== "")
    .map((word) => word.toUpperCase());

/** Why `value` is refused for `field`, or undefined when it may be sent. */
export function fieldProblem(
  field: FieldSpec,
  value: string | boolean | undefined,
): string | undefined {
  if (field.kind !== "text") return undefined;
  const text = typeof value === "string" ? value.trim() : "";
  if (text === "") return field.required === true ? `${field.label}: give a value` : undefined;
  if (DATE_FIELDS.has(field.name) && !isDate(text)) return `${field.label}: a date as YYYY-MM-DD`;
  if (CONTROLS_FIELDS.has(field.name)) {
    const bad = controlIds(text).find((id) => !IsmId.safeParse(id).success);
    if (bad !== undefined) return `${field.label}: ${bad} is not an ISM id such as ISM-1507`;
  }
  if (field.name === "limit") {
    const n = /^\d+$/.test(text) ? Number(text) : Number.NaN;
    if (!(n >= 1 && n <= MAX_SEARCH_HITS))
      return `${field.label}: a whole number from 1 to ${MAX_SEARCH_HITS}`;
  }
  return undefined;
}

/** Every field's problem, by name; empty when the form may be sent. */
export function formProblems(
  fields: readonly FieldSpec[],
  values: FieldValues,
): Record<string, string> {
  const problems: Record<string, string> = {};
  for (const field of fields) {
    const problem = fieldProblem(field, values[field.name]);
    if (problem !== undefined) problems[field.name] = problem;
  }
  return problems;
}

/** A form's values to start with: each field's initial value, as the terminal app's form starts. */
export const initialValues = (fields: readonly FieldSpec[], given: FieldValues = {}): FieldValues =>
  formValues(formState(fields, given));

/**
 * A form's fields split for display (#255): the first field and every required one stay in view;
 * the rest go under "More options" when there are at least two of them, so a short form is never
 * folded, nor is one whose switches list what they stand for: that is there to be read. Order is kept within each part.
 */
export function splitFields(fields: readonly FieldSpec[]): {
  main: readonly FieldSpec[];
  more: readonly FieldSpec[];
} {
  if (fields.some((field) => field.kind === "toggle" && field.items !== undefined)) {
    return { main: fields, more: [] };
  }
  const kept = (field: FieldSpec, index: number) =>
    index === 0 || (field.kind === "text" && field.required === true);
  const more = fields.filter((field, index) => !kept(field, index));
  if (more.length < 2) return { main: fields, more: [] };
  return { main: fields.filter(kept), more };
}

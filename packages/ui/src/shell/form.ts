import { type EditorKey, type EditorState, editKey, editorOf } from "#src/shell/editor.ts";
import type { FieldSpec, FieldValues } from "#src/shell/types.ts";

/**
 * A form, as each action with options opens it (P12): Tab or Down to the next field, Shift-Tab
 * or Up to the one before, Left and Right (or Space) to change a choice or a toggle, Enter to
 * submit, Esc to cancel. A required text field left empty stops the submit and is focused.
 */
export interface FormState {
  readonly fields: readonly FieldSpec[];
  readonly focus: number;
  /** One editor per text field, by name. */
  readonly texts: Readonly<Record<string, EditorState>>;
  /** The chosen value of each select field and the state of each toggle, by name. */
  readonly picks: Readonly<Record<string, string | boolean>>;
  readonly error: string | null;
}

export interface FormKey extends EditorKey {
  readonly up?: boolean;
  readonly down?: boolean;
  readonly enter?: boolean;
  readonly escape?: boolean;
  readonly tab?: boolean;
  readonly shift?: boolean;
}

export type FormStep =
  | { readonly kind: "state"; readonly state: FormState }
  | { readonly kind: "submit"; readonly values: FieldValues }
  | { readonly kind: "cancel" };

/** The longest text a field takes. */
export const MAX_FIELD_CHARS = 8000;

/** A form over `fields`, with `values` (such as the words after a slash command) filled in. */
export function formState(fields: readonly FieldSpec[], values: FieldValues = {}): FormState {
  const texts: Record<string, EditorState> = {};
  const picks: Record<string, string | boolean> = {};
  for (const field of fields) {
    const given = values[field.name];
    if (field.kind === "text") {
      texts[field.name] = editorOf(typeof given === "string" ? given : (field.initial ?? ""));
    } else if (field.kind === "toggle") {
      picks[field.name] = typeof given === "boolean" ? given : (field.initial ?? false);
    } else {
      const first = field.choices[0]?.value ?? "";
      picks[field.name] = typeof given === "string" ? given : (field.initial ?? first);
    }
  }
  const missing = fields.findIndex(
    (f) => f.kind === "text" && f.required === true && (texts[f.name]?.text ?? "") === "",
  );
  return { fields, focus: Math.max(0, missing), texts, picks, error: null };
}

/** Every field's value: text trimmed, choices and toggles as picked. */
export function formValues(state: FormState): FieldValues {
  const values: Record<string, string | boolean> = {};
  for (const field of state.fields) {
    values[field.name] =
      field.kind === "text"
        ? (state.texts[field.name]?.text ?? "").trim()
        : (state.picks[field.name] ?? "");
  }
  return values;
}

function cycle(state: FormState, field: FieldSpec, step: 1 | -1): FormState {
  if (field.kind === "toggle") {
    return { ...state, picks: { ...state.picks, [field.name]: state.picks[field.name] !== true } };
  }
  if (field.kind !== "select" || field.choices.length === 0) return state;
  const index = field.choices.findIndex((c) => c.value === state.picks[field.name]);
  const next = (index + step + field.choices.length) % field.choices.length;
  return {
    ...state,
    picks: { ...state.picks, [field.name]: field.choices[next]?.value ?? "" },
  };
}

function submit(state: FormState): FormStep {
  const values = formValues(state);
  const missing = state.fields.findIndex(
    (f) => f.kind === "text" && f.required === true && values[f.name] === "",
  );
  if (missing === -1) return { kind: "submit", values };
  const label = state.fields[missing]?.label ?? "This field";
  return { kind: "state", state: { ...state, focus: missing, error: `${label} is required` } };
}

/** The form after `key`. */
export function formKey(state: FormState, key: FormKey): FormStep {
  const focus = (index: number): FormStep => ({
    kind: "state",
    state: { ...state, focus: (index + state.fields.length) % state.fields.length, error: null },
  });
  if (key.escape) return { kind: "cancel" };
  if (key.enter) return submit(state);
  if ((key.tab && key.shift) || key.up) return focus(state.focus - 1);
  if (key.tab || key.down) return focus(state.focus + 1);
  const field = state.fields[state.focus];
  if (field === undefined) return { kind: "state", state };
  if (field.kind !== "text") {
    if (key.left) return { kind: "state", state: cycle(state, field, -1) };
    if (key.right || key.input === " ") return { kind: "state", state: cycle(state, field, 1) };
    return { kind: "state", state };
  }
  const editor = state.texts[field.name] ?? editorOf("");
  const next = editKey(editor, key, MAX_FIELD_CHARS);
  if (next === editor) return { kind: "state", state };
  return {
    kind: "state",
    state: { ...state, texts: { ...state.texts, [field.name]: next }, error: null },
  };
}

/** `form`, with pasted text inserted into the focused text field. */
export function formPaste(state: FormState, pasted: string): FormState {
  const field = state.fields[state.focus];
  if (field?.kind !== "text") return state;
  const editor = state.texts[field.name] ?? editorOf("");
  const next = editKey(editor, { input: pasted }, MAX_FIELD_CHARS);
  return { ...state, texts: { ...state.texts, [field.name]: next } };
}

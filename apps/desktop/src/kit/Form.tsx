import type { FieldSpec, FieldValues } from "@aa/core";
import { type ReactNode, useId, useState } from "react";
import { openDialog, saveDialog } from "#src/engine/transport.ts";
import { BlockedNote } from "#src/kit/BlockedNote.tsx";
import {
  formProblems,
  initialValues,
  type PathKind,
  pathKindOf,
  splitFields,
} from "#src/kit/fields.ts";
import type { Blocked } from "#src/state/blocked.ts";
import { Button } from "#src/ui/button.tsx";
import { Checkbox, Input, NativeSelect } from "#src/ui/input.tsx";

/** Opens the native dialog a path field asks for; resolves with the path, or null. */
export async function browseFor(kind: PathKind, title: string): Promise<string | null> {
  if (kind === "save-file") return saveDialog({ title });
  const picked = await openDialog({
    title,
    directory: kind === "open-folder" || kind === "new-folder",
    multiple: false,
  });
  return picked[0] ?? null;
}

export interface FieldProps {
  readonly field: FieldSpec;
  readonly value: string | boolean | undefined;
  readonly problem?: string | undefined;
  readonly onChange: (value: string | boolean) => void;
  /** Opens a native dialog; tests and the gallery pass their own. */
  readonly browse?: ((kind: PathKind, title: string) => Promise<string | null>) | undefined;
}

/** One labelled field, with its hint, its required mark and its inline problem (P14-T4). */
export function Field({ field, value, problem, onChange, browse = browseFor }: FieldProps) {
  const id = useId();
  const hintId = `${id}-hint`;
  const problemId = `${id}-problem`;
  const described = [field.hint !== undefined ? hintId : "", problem !== undefined ? problemId : ""]
    .filter(Boolean)
    .join(" ");
  const common = {
    id,
    "aria-describedby": described === "" ? undefined : described,
    "aria-invalid": problem !== undefined ? true : undefined,
  } as const;
  const label = (
    <label htmlFor={id} className="field-label">
      {field.label}
      {field.kind === "text" && field.required === true && (
        <span className="required">
          {" "}
          <span aria-hidden="true">*</span>
          <span className="visually-hidden">(required)</span>
        </span>
      )}
    </label>
  );
  let control: ReactNode;
  if (field.kind === "toggle") {
    return (
      <div className="field field-toggle">
        <Checkbox
          {...common}
          checked={value === true}
          onChange={(e) => onChange(e.target.checked)}
        />
        {label}
        {field.hint !== undefined && (
          <span id={hintId} className="field-hint">
            {field.hint}
          </span>
        )}
        {field.items !== undefined && (
          <ul className="field-items" aria-label={field.label}>
            {field.items.map((item) => (
              <li key={item}>{item}</li>
            ))}
          </ul>
        )}
      </div>
    );
  }
  if (field.kind === "select") {
    control = (
      <NativeSelect
        {...common}
        value={typeof value === "string" ? value : ""}
        onChange={(e) => onChange(e.target.value)}
      >
        {field.choices.map((choice) => (
          <option key={choice.value} value={choice.value}>
            {choice.hint === undefined ? choice.label : `${choice.label} (${choice.hint})`}
          </option>
        ))}
      </NativeSelect>
    );
  } else {
    const kind = pathKindOf(field);
    control = (
      <span className="field-row">
        <Input
          {...common}
          type="text"
          value={typeof value === "string" ? value : ""}
          placeholder={field.placeholder}
          required={field.required === true}
          onChange={(e) => onChange(e.target.value)}
        />
        {kind !== undefined && (
          <Button
            variant="secondary"
            onClick={async () => {
              const path = await browse(kind, field.label);
              if (path !== null) onChange(path);
            }}
          >
            Browse<span className="visually-hidden"> for {field.label}</span>
          </Button>
        )}
      </span>
    );
  }
  return (
    <div className="field">
      {label}
      {control}
      {field.hint !== undefined && (
        <span id={hintId} className="field-hint">
          {field.hint}
        </span>
      )}
      {problem !== undefined && (
        <span id={problemId} className="field-problem" role="alert">
          {problem}
        </span>
      )}
    </div>
  );
}

export interface GeneratedFormProps {
  readonly fields: readonly FieldSpec[];
  readonly submitLabel: string;
  readonly onSubmit: (values: FieldValues) => void;
  readonly onCancel?: (() => void) | undefined;
  readonly initial?: FieldValues | undefined;
  readonly busy?: boolean | undefined;
  /** What keeps the filled form from being sent now (#302). */
  readonly blocked?: ((values: FieldValues) => Blocked | null) | undefined;
  readonly browse?: FieldProps["browse"];
}

/**
 * A form built from an action's field specs (P14-T4): labelled inputs with hints, placeholders,
 * required marks and inline checks; optional fields under More options (#255), opened when one
 * of them has a problem; Enter submits (the native form), Esc in a dialog cancels.
 */
export function GeneratedForm({
  fields,
  submitLabel,
  onSubmit,
  onCancel,
  initial,
  busy,
  blocked,
  browse,
}: GeneratedFormProps) {
  const [values, setValues] = useState<FieldValues>(() => initialValues(fields, initial));
  const [shown, setShown] = useState<Record<string, string>>({});
  const { main, more } = splitFields(fields);
  const held = blocked?.(values) ?? null;
  const draw = (field: FieldSpec) => (
    <Field
      key={field.name}
      field={field}
      value={values[field.name]}
      problem={shown[field.name]}
      browse={browse}
      onChange={(value) => setValues((current) => ({ ...current, [field.name]: value }))}
    />
  );
  return (
    <form
      className="form"
      noValidate
      onSubmit={(event) => {
        event.preventDefault();
        const problems = formProblems(fields, values);
        setShown(problems);
        if (Object.keys(problems).length === 0) onSubmit(values);
      }}
    >
      {main.map(draw)}
      {more.length > 0 && (
        <details
          className="more-options"
          open={more.some((field) => shown[field.name] !== undefined) || undefined}
        >
          <summary>More options</summary>
          {more.map(draw)}
        </details>
      )}
      <div className="form-actions">
        <Button type="submit" disabled={busy === true || held !== null}>
          {submitLabel}
        </Button>
        {onCancel !== undefined && (
          <Button variant="secondary" onClick={onCancel}>
            Cancel
          </Button>
        )}
      </div>
      <BlockedNote blocked={held} />
    </form>
  );
}

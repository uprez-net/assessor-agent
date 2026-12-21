import type { FieldValues, GuiPrompt, GuiPromptAnswer } from "@aa/core";
import { type ReactNode, useState } from "react";
import { Dialog } from "#src/kit/Dialog.tsx";
import { GeneratedForm } from "#src/kit/Form.tsx";

export interface PromptDialogProps {
  readonly prompt: GuiPrompt;
  readonly onAnswer: (answer: GuiPromptAnswer) => void;
}

/** A question drawn in a page instead of a dialog (#260): its own label and button words. */
export interface PromptFormProps extends PromptDialogProps {
  /** The field's label; "Answer" in a dialog, whose title asks the question. */
  readonly label?: string | undefined;
  readonly submitLabel?: string | undefined;
  readonly cancelLabel?: string | undefined;
}

/** A danger confirm's button names the act: the question's words up to its question mark. */
export const actOf = (title: string): string => {
  const words = title.split("?")[0]?.trim() ?? "";
  return words === "" || words.length > 60 ? "Yes, go ahead" : words;
};

const cancel: GuiPromptAnswer = { ok: false };

export function TextPrompt({
  prompt,
  onAnswer,
  label,
  submitLabel = "OK",
  cancelLabel = "Cancel",
}: PromptFormProps) {
  const masked = prompt.kind === "password";
  const [value, setValue] = useState(
    typeof prompt.initial === "string" && !masked ? prompt.initial : "",
  );
  return (
    <form
      className="form"
      onSubmit={(event) => {
        event.preventDefault();
        onAnswer({ ok: true, value });
        // A masked answer is sent once and not kept.
        if (masked) setValue("");
      }}
    >
      <div className="field">
        <label className="field-label" htmlFor={`prompt-${prompt.promptId}`}>
          {label ?? (masked ? "Answer (hidden as you type)" : "Answer")}
        </label>
        <input
          id={`prompt-${prompt.promptId}`}
          type={masked ? "password" : "text"}
          autoComplete="off"
          spellCheck={false}
          value={value}
          placeholder={prompt.placeholder}
          aria-invalid={prompt.error !== undefined ? true : undefined}
          aria-describedby={
            prompt.error !== undefined ? `prompt-${prompt.promptId}-error` : undefined
          }
          onChange={(event) => setValue(event.target.value)}
        />
        {prompt.error !== undefined && (
          <span id={`prompt-${prompt.promptId}-error`} className="field-problem" role="alert">
            {prompt.error}
          </span>
        )}
      </div>
      <div className="form-actions">
        <button type="submit" className="button">
          {submitLabel}
        </button>
        <button type="button" className="button button-quiet" onClick={() => onAnswer(cancel)}>
          {cancelLabel}
        </button>
      </div>
    </form>
  );
}

export function SelectPrompt({
  prompt,
  onAnswer,
  label,
  submitLabel = "Choose",
  cancelLabel = "Cancel",
}: PromptFormProps) {
  const choices = prompt.choices ?? [];
  const [picked, setPicked] = useState(
    typeof prompt.initial === "string" ? prompt.initial : (choices[0]?.value ?? ""),
  );
  const [own, setOwn] = useState("");
  const custom = "\u0001custom";
  return (
    <form
      className="form"
      onSubmit={(event) => {
        event.preventDefault();
        onAnswer({ ok: true, value: picked === custom ? own : picked });
      }}
    >
      <fieldset className="choices">
        <legend className={label === undefined ? "visually-hidden" : "field-label"}>
          {label ?? prompt.title}
        </legend>
        {choices.map((choice) => (
          <label key={choice.value} className="choice">
            <input
              type="radio"
              name={`prompt-${prompt.promptId}`}
              value={choice.value}
              checked={picked === choice.value}
              onChange={() => setPicked(choice.value)}
            />
            <span>{choice.label}</span>
            {choice.hint !== undefined && <span className="choice-hint">{choice.hint}</span>}
          </label>
        ))}
        {prompt.custom !== undefined && (
          <label className="choice">
            <input
              type="radio"
              name={`prompt-${prompt.promptId}`}
              checked={picked === custom}
              onChange={() => setPicked(custom)}
            />
            <span>{prompt.custom}</span>
          </label>
        )}
      </fieldset>
      {picked === custom && (
        <div className="field">
          <label className="field-label" htmlFor={`prompt-${prompt.promptId}-own`}>
            Your own value
          </label>
          <input
            id={`prompt-${prompt.promptId}-own`}
            value={own}
            onChange={(e) => setOwn(e.target.value)}
          />
        </div>
      )}
      {prompt.error !== undefined && (
        <p className="field-problem" role="alert">
          {prompt.error}
        </p>
      )}
      <div className="form-actions">
        <button type="submit" className="button">
          {submitLabel}
        </button>
        <button type="button" className="button button-quiet" onClick={() => onAnswer(cancel)}>
          {cancelLabel}
        </button>
      </div>
    </form>
  );
}

/**
 * A question the sidecar asks (P14-T4): text, a masked password, a choice, a confirm or a form.
 * A danger confirm is drawn in the warning colour with the act named on its button; Esc cancels,
 * as Esc does at a terminal prompt.
 */
export function PromptDialog({ prompt, onAnswer }: PromptDialogProps) {
  const danger = prompt.kind === "confirm" && prompt.danger === true;
  let body: ReactNode;
  if (prompt.kind === "text" || prompt.kind === "password")
    body = <TextPrompt prompt={prompt} onAnswer={onAnswer} />;
  else if (prompt.kind === "select") body = <SelectPrompt prompt={prompt} onAnswer={onAnswer} />;
  else if (prompt.kind === "form")
    body = (
      <GeneratedForm
        fields={prompt.fields ?? []}
        submitLabel={prompt.submitLabel ?? "OK"}
        onSubmit={(values: FieldValues) => onAnswer({ ok: true, value: values })}
        onCancel={() => onAnswer(cancel)}
      />
    );
  else
    body = (
      <div className="form-actions">
        <button
          type="button"
          className={`button${danger ? " button-danger" : ""}`}
          data-autofocus={prompt.initial !== false ? "" : undefined}
          onClick={() => onAnswer({ ok: true, value: true })}
        >
          {danger ? actOf(prompt.title) : "Yes"}
        </button>
        <button
          type="button"
          className="button button-quiet"
          data-autofocus={prompt.initial === false ? "" : undefined}
          onClick={() => onAnswer({ ok: true, value: false })}
        >
          No
        </button>
      </div>
    );
  return (
    <Dialog
      title={prompt.title}
      danger={danger}
      onClose={() => onAnswer(cancel)}
      wide={prompt.kind === "form"}
      kind="prompt"
    >
      {prompt.message !== undefined && <p className="dialog-message">{prompt.message}</p>}
      {body}
    </Dialog>
  );
}

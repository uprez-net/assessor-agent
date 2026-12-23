import type { FieldChoice } from "@aa/core";
import { choiceText, fuzzyFilter } from "@aa/ui/pure";
import { useState } from "react";
import { Badge, type BadgeTone } from "#src/kit/Badge.tsx";
import { cancel, type PromptFormProps } from "#src/kit/prompt-props.ts";

/** Lists longer than this get a filter box, as the terminal's dropdowns filter as you type. */
const FILTER_FROM = 10;
const CUSTOM = "\u0001custom";

/** How a choice's badge is tinted: a model in memory is good news; the rest are plain tags. */
const BADGE_TONES: Readonly<Record<string, BadgeTone>> = {
  loaded: "ok",
  reasoning: "primary",
  embedding: "info",
};

/**
 * What Choose submits: the assessor's own value for the custom row, else the picked choice while a
 * row the filter shows holds it; undefined (Choose is off) while the filter hides it.
 */
export function submittedChoice(
  picked: string,
  shown: readonly Pick<FieldChoice, "value">[],
  own: string,
): string | undefined {
  if (picked === CUSTOM) return own;
  return shown.some((choice) => choice.value === picked) ? picked : undefined;
}

function ChoiceRow({
  choice,
  name,
  picked,
  onPick,
}: {
  choice: FieldChoice;
  name: string;
  picked: boolean;
  onPick: () => void;
}) {
  return (
    <label className="choice">
      <input type="radio" name={name} value={choice.value} checked={picked} onChange={onPick} />
      <span>{choice.label}</span>
      {choice.badges?.map((badge) => (
        <Badge key={badge} tone={BADGE_TONES[badge] ?? "neutral"}>
          {badge}
        </Badge>
      ))}
      {choice.hint !== undefined && <span className="choice-hint">{choice.hint}</span>}
    </label>
  );
}

/**
 * A choice the sidecar asks: one radio per choice, with its badges (a model's kind, "loaded") and
 * hint; a long list, such as the models a provider offers (#265), gets a filter box using the
 * terminal app's own fuzzy match over the same text. A `custom` choice lets the assessor type a
 * value of their own.
 */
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
  const [filter, setFilter] = useState("");
  const shown = fuzzyFilter(choices, filter, choiceText);
  const submitted = submittedChoice(picked, shown, own);
  const name = `prompt-${prompt.promptId}`;
  return (
    <form
      className="form"
      onSubmit={(event) => {
        event.preventDefault();
        if (submitted !== undefined) onAnswer({ ok: true, value: submitted });
      }}
    >
      {choices.length > FILTER_FROM && (
        <input
          type="search"
          className="choice-filter"
          aria-label="Filter the choices"
          placeholder={`Type to filter ${choices.length} choices`}
          value={filter}
          onChange={(event) => setFilter(event.target.value)}
        />
      )}
      <fieldset className="choices">
        <legend className={label === undefined ? "visually-hidden" : "field-label"}>
          {label ?? prompt.title}
        </legend>
        {shown.map((choice) => (
          <ChoiceRow
            key={choice.value}
            choice={choice}
            name={name}
            picked={picked === choice.value}
            onPick={() => setPicked(choice.value)}
          />
        ))}
        {shown.length === 0 && <p className="choice-hint">Nothing matches.</p>}
        {prompt.custom !== undefined && (
          <label className="choice">
            <input
              type="radio"
              name={name}
              checked={picked === CUSTOM}
              onChange={() => setPicked(CUSTOM)}
            />
            <span>{prompt.custom}</span>
          </label>
        )}
      </fieldset>
      {picked === CUSTOM && (
        <div className="field">
          <label className="field-label" htmlFor={`${name}-own`}>
            Your own value
          </label>
          <input id={`${name}-own`} value={own} onChange={(e) => setOwn(e.target.value)} />
        </div>
      )}
      {prompt.error !== undefined && (
        <p className="field-problem" role="alert">
          {prompt.error}
        </p>
      )}
      <div className="form-actions">
        <button type="submit" className="button" disabled={submitted === undefined}>
          {submitLabel}
        </button>
        <button type="button" className="button button-quiet" onClick={() => onAnswer(cancel)}>
          {cancelLabel}
        </button>
      </div>
    </form>
  );
}

import {
  type ModelProvider,
  SETUP_STEP_TITLES,
  type SetupStep,
  SetupStep as SetupSteps,
} from "@aa/core";
import { setupNextStep } from "@aa/ui/pure";
import { Badge } from "#src/kit/Badge.tsx";
import { Icon } from "#src/kit/icons.tsx";
import { PromptDialog, TextPrompt } from "#src/kit/PromptDialog.tsx";
import type { PromptDialogProps } from "#src/kit/prompt-props.ts";
import { SelectPrompt } from "#src/kit/SelectPrompt.tsx";
import { ProviderCards } from "#src/screens/setup/ProviderCards.tsx";
import {
  isMovePrompt,
  isProviderPrompt,
  isSummaryPrompt,
  moveButtons,
  RESULT_LOOK,
  resultOf,
  STEP_LOOK,
  stepState,
} from "#src/screens/setup/setup-view.ts";
import type { LogEntry } from "#src/state/app-state.ts";

/** The steps down the side: done, current and to do, each with an icon and words (#260). */
export function StepRail({ current, ended }: { current: SetupStep; ended: boolean }) {
  return (
    <ol className="steps-rail" aria-label="Setup steps">
      {SetupSteps.options.map((id, index) => {
        const state = stepState(id, current, ended);
        return (
          <li
            key={id}
            className={`step step-${state}`}
            aria-current={state === "current" ? "step" : undefined}
          >
            <span className="step-number">
              {state === "todo" ? index + 1 : <Icon name={STEP_LOOK[state].icon} />}
            </span>{" "}
            {SETUP_STEP_TITLES[id]}
            <span className="visually-hidden">, {STEP_LOOK[state].words}</span>
          </li>
        );
      })}
    </ol>
  );
}

/**
 * What a step found (#260): the result in words, an icon and a colour, the flow's own text, and
 * what to do next when it did not pass. Steps that check nothing show the text alone.
 */
export function StepFinding({
  entry,
  step,
  provider,
}: {
  entry: LogEntry;
  step: SetupStep;
  provider: ModelProvider | undefined;
}) {
  const result = resultOf(entry.tone);
  const look = result === null ? null : RESULT_LOOK[result];
  const next =
    result === "failed" || result === "attention" ? setupNextStep(step, provider) : undefined;
  return (
    <section
      className={`output setup-finding tone-${entry.tone}`}
      aria-label={entry.title ?? "What setup found"}
    >
      <h3 className="output-title">
        {entry.title}
        {look !== null && (
          <Badge tone={look.tone} icon={look.icon}>
            {look.words}
          </Badge>
        )}
      </h3>
      <pre className="output-text">{entry.text}</pre>
      {next !== undefined && (
        <p className="setup-next">
          <Icon name="info" />
          <span>
            <strong>What to do next: </strong>
            {next}
          </span>
        </p>
      )}
    </section>
  );
}

interface SetupQuestionProps extends PromptDialogProps {
  readonly onPicked: (provider: ModelProvider) => void;
  /** On the summary page: create the first engagement once setup ends. */
  readonly onCreate: () => void;
}

/**
 * The flow's question in the page, not a dialog (#260): the move after a step as footer buttons,
 * the model server as provider cards, other questions as an inline field with Continue and Back.
 * No answer (Back, or Esc) goes back a step, as at a terminal.
 */
export function SetupQuestion({ prompt, onAnswer, onPicked, onCreate }: SetupQuestionProps) {
  if (isProviderPrompt(prompt))
    return <ProviderCards prompt={prompt} onAnswer={onAnswer} onPicked={onPicked} />;
  if (isMovePrompt(prompt)) {
    const summary = isSummaryPrompt(prompt);
    return (
      <fieldset className="setup-footer">
        <legend className="setup-question">{prompt.title}</legend>
        {summary && (
          <button type="button" className="button" onClick={onCreate}>
            <Icon name="add" />
            Create your first engagement
          </button>
        )}
        {moveButtons(prompt).map((move) => (
          <button
            key={move.value}
            type="button"
            className={`button${move.primary && !summary ? "" : " button-quiet"}`}
            onClick={() => onAnswer({ ok: true, value: move.value })}
          >
            <Icon name={move.icon} />
            {move.label}
          </button>
        ))}
      </fieldset>
    );
  }
  const labels = { label: prompt.title, submitLabel: "Continue", cancelLabel: "Back" };
  if (prompt.kind === "text") return <TextPrompt prompt={prompt} onAnswer={onAnswer} {...labels} />;
  if (prompt.kind === "select")
    return <SelectPrompt prompt={prompt} onAnswer={onAnswer} {...labels} />;
  return <PromptDialog prompt={prompt} onAnswer={onAnswer} />;
}

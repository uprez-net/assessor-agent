import { type ReactNode, useMemo, useState } from "react";
import { ActionPanel } from "#src/screens/ActionPanel.tsx";
import { useAppState } from "#src/shell/context.ts";

export interface ActionChoice {
  readonly id: string;
  /** A short name for the switcher; the action's own title heads its panel. */
  readonly label: string;
  readonly intro?: ReactNode;
  /** Runs at once when chosen: a list or a report that only reads. */
  readonly autoRun?: boolean;
  readonly submitLabel?: string;
}

/**
 * A screen of related actions (P14-T5 to T15): a quiet switcher across the top, and the chosen
 * action's panel below it. Every action the switcher offers is the registry's own.
 */
export function ActionScreen({
  choices,
  label,
}: {
  choices: readonly ActionChoice[];
  label: string;
}) {
  const [chosen, setChosen] = useState(choices[0]?.id ?? "");
  const actions = useAppState((state) => state.actions);
  const known = useMemo(() => new Set(actions.map((action) => action.id)), [actions]);
  const choice = choices.find((c) => c.id === chosen);
  return (
    <>
      <fieldset className="switcher">
        <legend className="visually-hidden">{label}</legend>
        {choices.map((c) => (
          <button
            key={c.id}
            type="button"
            className="switcher-item"
            aria-pressed={c.id === chosen}
            disabled={known.size > 0 && !known.has(c.id)}
            onClick={() => setChosen(c.id)}
          >
            {c.label}
          </button>
        ))}
      </fieldset>
      {choice !== undefined && (
        <ActionPanel
          key={choice.id}
          actionId={choice.id}
          intro={choice.intro}
          autoRun={choice.autoRun === true}
          {...(choice.submitLabel !== undefined && { submitLabel: choice.submitLabel })}
        />
      )}
    </>
  );
}

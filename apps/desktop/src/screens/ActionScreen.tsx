import type { FieldValues } from "@aa/core";
import { type ReactNode, useMemo, useState } from "react";
import { Icon, type IconName } from "#src/kit/icons.tsx";
import { ActionPanel } from "#src/screens/ActionPanel.tsx";
import { useAppState } from "#src/shell/context.ts";

export interface ActionChoice {
  readonly id: string;
  /** A short name for the switcher; the action's own title heads its panel. */
  readonly label: string;
  /** The tab's icon, beside its words (#255). */
  readonly icon?: IconName;
  readonly intro?: ReactNode;
  /** Runs at once when chosen: a list or a report that only reads. */
  readonly autoRun?: boolean;
  readonly submitLabel?: string;
}

/** Which tab another part of the screen opened, with any values it fills in (Models' cards). */
export interface ChosenTab {
  readonly id: string;
  readonly initial?: FieldValues;
}

/**
 * A screen of related actions (P14-T5 to T15): a quiet switcher across the top, each tab with its
 * icon (#255), the chosen action's one-line description under it (#258, the registry's own
 * sentence), and its panel below. The first tab is the screen's main task, chosen at first.
 * Every action the switcher offers is the registry's own.
 */
export function ActionScreen({
  choices,
  label,
  tab,
  onTab,
}: {
  choices: readonly ActionChoice[];
  label: string;
  /** The tab shown, when the screen chooses it; otherwise the switcher keeps its own. */
  tab?: ChosenTab;
  onTab?: (tab: ChosenTab) => void;
}) {
  const [own, setOwn] = useState<ChosenTab>({ id: choices[0]?.id ?? "" });
  const current = tab ?? own;
  const chosen = current.id;
  // Choosing the tab already open changes nothing: its prefill and what was typed stay.
  const setChosen = (id: string) => {
    if (id === chosen) return;
    if (onTab === undefined) setOwn({ id });
    else onTab({ id });
  };
  const actions = useAppState((state) => state.actions);
  const known = useMemo(() => new Set(actions.map((action) => action.id)), [actions]);
  const choice = choices.find((c) => c.id === chosen);
  const description = actions.find((action) => action.id === chosen)?.description;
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
            {c.icon !== undefined && <Icon name={c.icon} />}
            {c.label}
          </button>
        ))}
      </fieldset>
      {description !== undefined && <p className="tab-description">{description}</p>}
      {choice !== undefined && (
        <ActionPanel
          key={`${choice.id}:${JSON.stringify(current.initial ?? {})}`}
          actionId={choice.id}
          {...(current.initial !== undefined && { initial: current.initial })}
          intro={choice.intro}
          autoRun={choice.autoRun === true}
          {...(choice.submitLabel !== undefined && { submitLabel: choice.submitLabel })}
        />
      )}
    </>
  );
}

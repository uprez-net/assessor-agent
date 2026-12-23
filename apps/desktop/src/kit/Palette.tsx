import type { FieldValues, GuiActionSpec } from "@aa/core";
import { actionText, fuzzyFilter } from "@aa/ui/pure";
import { useId, useState } from "react";
import { Dialog } from "#src/kit/Dialog.tsx";
import { GeneratedForm } from "#src/kit/Form.tsx";
import { Input } from "#src/ui/input.tsx";

export interface PaletteProps {
  readonly actions: readonly GuiActionSpec[];
  /** False while no engagement is open: actions that need one are left out. */
  readonly engagementOpen: boolean;
  readonly onRun: (action: GuiActionSpec, values: FieldValues) => void;
  readonly onClose: () => void;
}

/** The most matches listed at once. */
const SHOWN = 12;

/** The actions the palette offers now, best match first, by the terminal app's fuzzy match. */
export const paletteMatches = (
  actions: readonly GuiActionSpec[],
  query: string,
  engagementOpen: boolean,
): GuiActionSpec[] =>
  fuzzyFilter(
    actions.filter((action) => engagementOpen || !action.engagement),
    query.startsWith("/") ? query.slice(1) : query,
    actionText,
  );

/**
 * The command palette, Ctrl-K or Cmd-K (P14-T4): every action, found by the terminal app's own
 * fuzzy match over its title, group, slash command and keywords. An action with fields opens its
 * form; one without runs at once.
 */
export function Palette({ actions, engagementOpen, onRun, onClose }: PaletteProps) {
  const [query, setQuery] = useState("");
  const [cursor, setCursor] = useState(0);
  const [chosen, setChosen] = useState<GuiActionSpec | null>(null);
  const listId = useId();
  const matches = paletteMatches(actions, query, engagementOpen).slice(0, SHOWN);
  const choose = (action: GuiActionSpec | undefined) => {
    if (action === undefined) return;
    if (action.fields.length === 0) {
      onRun(action, {});
      onClose();
    } else setChosen(action);
  };
  if (chosen !== null) {
    return (
      <Dialog title={chosen.title} onClose={onClose} wide>
        <GeneratedForm
          fields={chosen.fields}
          submitLabel="Run"
          onCancel={onClose}
          onSubmit={(values) => {
            onRun(chosen, values);
            onClose();
          }}
        />
      </Dialog>
    );
  }
  const optionId = (index: number) => `${listId}-${index}`;
  return (
    <Dialog title="Run an action" onClose={onClose} wide>
      <label htmlFor={`${listId}-query`} className="visually-hidden">
        Search the actions
      </label>
      <Input
        id={`${listId}-query`}
        className="palette-input"
        role="combobox"
        aria-expanded="true"
        aria-controls={listId}
        aria-activedescendant={matches.length > 0 ? optionId(cursor) : undefined}
        placeholder="Type to search, such as ingest or /rfi-add"
        value={query}
        onChange={(event) => {
          setQuery(event.target.value);
          setCursor(0);
        }}
        onKeyDown={(event) => {
          if (event.key === "ArrowDown") setCursor((c) => Math.min(c + 1, matches.length - 1));
          else if (event.key === "ArrowUp") setCursor((c) => Math.max(c - 1, 0));
          else if (event.key === "Enter") choose(matches[cursor]);
          else return;
          event.preventDefault();
        }}
      />
      {/* biome-ignore lint/a11y/noNoninteractiveElementToInteractiveRole: the ARIA combobox pattern; the input above takes the keys */}
      <ul id={listId} role="listbox" aria-label="Actions" className="palette-list">
        {matches.map((action, index) => (
          // biome-ignore lint/a11y/useKeyWithClickEvents: the combobox input above keeps focus and takes the keys
          // biome-ignore lint/a11y/useFocusableInteractive: an option of the ARIA combobox pattern is never focused itself
          <li
            key={action.id}
            id={optionId(index)}
            // biome-ignore lint/a11y/noNoninteractiveElementToInteractiveRole: an option of the ARIA combobox pattern
            role="option"
            aria-selected={index === cursor}
            className="palette-item"
            onClick={() => choose(action)}
          >
            <span className="palette-title">{action.title}</span>
            <span className="palette-meta">
              {action.group}
              {action.slash !== undefined && ` · /${action.slash}`}
              {action.shortcut !== undefined && ` · ${action.shortcut}`}
            </span>
          </li>
        ))}
      </ul>
      {matches.length === 0 && <p className="empty">No action matches.</p>}
    </Dialog>
  );
}

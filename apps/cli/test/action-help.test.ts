import { describe, expect, test } from "bun:test";
import { ACTION_DESCRIPTIONS } from "@aa/ui/pure";
import { guiActionSpec } from "#src/gui/catalog.ts";
import { TUI_ACTIONS } from "#src/tui/actions/index.ts";

/**
 * Help on every action and field (#258): an action with no plain sentence, or a field with no
 * hint, fails here, so a new one cannot reach the desktop app or the terminal app unexplained.
 */
describe("every action and field explains itself", () => {
  test("each action has a sentence, and the desktop app is sent it", () => {
    for (const action of TUI_ACTIONS) {
      const sentence = ACTION_DESCRIPTIONS[action.id];
      expect(sentence, action.id).toBeString();
      expect(sentence?.trim().length ?? 0, action.id).toBeGreaterThan(10);
      expect(guiActionSpec(action).description, action.id).toBe(sentence);
    }
  });
  test("no sentence names an action that no longer exists", () => {
    const ids = new Set(TUI_ACTIONS.map((action) => action.id));
    for (const id of Object.keys(ACTION_DESCRIPTIONS)) expect(ids.has(id), id).toBeTrue();
  });
  test("each field has a hint", () => {
    for (const action of TUI_ACTIONS)
      for (const field of action.fields)
        expect(field.hint?.trim() ?? "", `${action.id}.${field.name}`).not.toBe("");
  });
});

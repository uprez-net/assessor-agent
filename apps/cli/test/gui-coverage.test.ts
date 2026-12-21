import { afterEach, beforeEach, describe, expect, test } from "bun:test";
import { rm } from "node:fs/promises";
import { fixtureAssets } from "@aa/controls/testing";
import { memoryKeyStore } from "@aa/core";
import { tempDataRoot } from "@aa/store/testing";
import { actionText, fuzzyFilter } from "@aa/ui/pure";
import { nonInteractivePrompter } from "#src/prompt/prompter.ts";
import { TUI_ACTIONS } from "#src/tui/actions/index.ts";
import { type GuiDriver, startGui } from "./gui-support.ts";

/**
 * Coverage (P14-T17, #246): the desktop app reaches every TUI action, because its palette lists
 * whatever `listActions` returns, the sidecar returns the whole registry, and its match finds each.
 */

let dataRoot = "";
let gui: GuiDriver | undefined;
beforeEach(async () => {
  dataRoot = await tempDataRoot();
});
afterEach(async () => {
  if (gui !== undefined) await gui.close();
  gui = undefined;
  await rm(dataRoot, { recursive: true, force: true });
});

describe("every TUI action in the desktop app", () => {
  test("listActions returns the whole registry, each with its fields and section", async () => {
    gui = startGui(
      {
        assets: fixtureAssets("2000.01", "2000.06"),
        keyStore: memoryKeyStore({ available: true }),
        env: {},
        prompter: nonInteractivePrompter,
      },
      dataRoot,
    );
    const from = gui.events.length;
    gui.send({ request: "listActions" });
    const listed = await gui.next("actions", () => true, from);
    const ids = listed.items.map((item) => item.id);
    expect(ids).toEqual(TUI_ACTIONS.map((action) => action.id));
    expect(new Set(ids).size).toBe(ids.length);
    for (const [index, item] of listed.items.entries()) {
      const action = TUI_ACTIONS[index];
      expect(item.title).toBe(action?.title ?? "");
      expect(item.fields.map((field) => field.name)).toEqual(
        action?.fields.map((field) => field.name) ?? [],
      );
      expect(item.engagement).toBe(action?.engagement ?? true);
    }
    // The palette's own match (fuzzyFilter over actionText) finds each action by its title,
    // among the twelve it lists at once.
    for (const item of listed.items) {
      const found = fuzzyFilter(listed.items, item.title, actionText).slice(0, 12);
      expect(found.map((match) => match.id)).toContain(item.id);
    }
  });
});

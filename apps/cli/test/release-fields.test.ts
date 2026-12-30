import { afterEach, beforeEach, describe, expect, test } from "bun:test";
import { rm } from "node:fs/promises";
import { bundledVersions } from "@aa/controls";
import { fixtureAssets, memoryAssets } from "@aa/controls/testing";
import { type FieldSpec, memoryKeyStore, RuleSettingName } from "@aa/core";
import { tempDataRoot } from "@aa/store/testing";
import { actionsWithChoices, releasesIn } from "#src/controls/releases.ts";
import type { OpenEngagement } from "#src/engagement/session.ts";
import { nonInteractivePrompter } from "#src/prompt/prompter.ts";
import type { TuiAction } from "#src/tui/action.ts";
import { TUI_ACTIONS } from "#src/tui/actions/index.ts";
import { type GuiDriver, startGui } from "./gui-support.ts";

/** The ISM release fields are lists of the bundled releases, never typed text (#304). */

const TWO = { assets: fixtureAssets("2000.01", "2000.06") };
const pinnedTo = (ismVersion: string) => ({ manifest: { ismVersion } }) as OpenEngagement;

function field(actions: readonly TuiAction[], id: string, name: string): FieldSpec {
  const found = actions.find((a) => a.id === id)?.fields.find((f) => f.name === name);
  if (found === undefined) throw new Error(`no ${name} in ${id}`);
  return found;
}

const values = (spec: FieldSpec) =>
  spec.kind === "select" ? spec.choices.map((choice) => choice.value) : null;

describe("the release fields", () => {
  test("ISM release lists every bundled release, newest first and chosen", () => {
    const spec = field(actionsWithChoices(TUI_ACTIONS, TWO, null), "controls-list", "ism");
    expect(spec).toEqual({
      kind: "select",
      name: "ism",
      label: "ISM release",
      choices: [
        { value: "2000.06", label: "2000.06 (newest)" },
        { value: "2000.01", label: "2000.01" },
      ],
      initial: "2000.06",
    });
  });

  test("Newer release lists only those after the engagement's own", () => {
    const of = (pin: string) =>
      field(actionsWithChoices(TUI_ACTIONS, TWO, pinnedTo(pin)), "controls-diff", "to");
    expect(values(of("2000.01"))).toEqual(["2000.06"]);
    expect(of("2000.06")).toMatchObject({
      kind: "select",
      choices: [{ value: "", label: "No newer release in this version of aa" }],
    });
  });

  test("a build that bundles no release takes a typed one", () => {
    const actions = actionsWithChoices(TUI_ACTIONS, { assets: memoryAssets({}) }, null);
    expect(field(actions, "controls-list", "ism").kind).toBe("text");
    expect(field(actions, "controls-diff", "to").kind).toBe("text");
  });

  test("Remove a setting lists every rule setting", () => {
    expect(values(field(TUI_ACTIONS, "rules-set", "unset"))).toEqual([
      "",
      ...RuleSettingName.options,
    ]);
  });
});

describe("the desktop engine", () => {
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

  test("sends every bundled release when it starts and in the action's list", async () => {
    gui = startGui(
      {
        ...TWO,
        keyStore: memoryKeyStore({ available: true }),
        env: {},
        prompter: nonInteractivePrompter,
      },
      dataRoot,
    );
    const bundled = bundledVersions(TWO.assets);
    if (!bundled.ok) throw new Error("no fixture releases");
    expect((await gui.next("ready")).ismReleases).toEqual(bundled.value);
    expect(releasesIn(TWO)).toEqual(bundled.value);
    const sent = await gui.request({ request: "listActions" });
    const listed = sent.find((event) => event.event === "actions");
    const spec = listed?.items
      .find((item) => item.id === "controls-list")
      ?.fields.find((f) => f.name === "ism");
    expect(spec === undefined ? null : values(spec)).toEqual(bundled.value.toReversed());
  });
});

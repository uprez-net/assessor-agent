import { describe, expect, test } from "bun:test";
import type { FieldSpec } from "@aa/core";
import { GLOSSARY } from "@aa/ui/pure";
import { renderToStaticMarkup } from "react-dom/server";
import { splitFields } from "#src/kit/fields.ts";
import { Gallery } from "#src/kit/Gallery.tsx";
import { InfoButton, nextOpen, Tooltip } from "#src/kit/Help.tsx";
import { ICON_NAMES, Icon } from "#src/kit/icons.tsx";
import { NAV_GROUPS, navGroups, SCREEN_ICONS, SCREEN_INTROS } from "#src/shell/labels.ts";
import { SCREENS } from "#src/state/controller.ts";

/** Each `<button>` in the markup whose words (its text with tags taken out) are empty. */
const iconOnlyButtons = (html: string): string[] =>
  [...html.matchAll(/<button\b([^>]*)>([\s\S]*?)<\/button>/g)]
    .filter((match) => (match[2] ?? "").replace(/<[^>]*>/g, "").trim() === "")
    .map((match) => match[1] ?? "");

describe("icons, tooltips and help (#258, #259)", () => {
  test("every icon renders, hidden from screen readers", () => {
    for (const name of ICON_NAMES) {
      const html = renderToStaticMarkup(<Icon name={name} />);
      expect(html).toContain(`data-icon="${name}"`);
      expect(html).toContain('aria-hidden="true"');
      expect(html).toMatch(/<(?:path|circle|rect|line|polyline|polygon|ellipse)\b/);
    }
  });

  test("the gallery shows every icon, and every icon-only button there has a name", () => {
    const html = renderToStaticMarkup(<Gallery />);
    for (const name of ICON_NAMES) expect(html).toContain(`data-icon="${name}"`);
    const bare = iconOnlyButtons(html);
    expect(bare.length).toBeGreaterThan(0);
    for (const attributes of bare) expect(attributes).toMatch(/aria-label="[^"]+"/);
  });

  test("an info button is named for its topic; a tooltip is tied to its control", () => {
    const info = renderToStaticMarkup(<InfoButton topic="embeddings" term="embeddings" />);
    for (const attributes of iconOnlyButtons(info))
      expect(attributes).toContain('aria-label="About embeddings"');
    const tip = renderToStaticMarkup(
      <Tooltip text="Lock now">
        <button type="button">Lock</button>
      </Tooltip>,
    );
    const describedBy = /aria-describedby="([^"]+)"/.exec(tip)?.[1];
    expect(describedBy).toBeDefined();
    expect(tip).toContain(`role="tooltip" id="${describedBy}"`);
    expect(tip).toContain("hidden");
  });

  test("hover and focus open a tooltip; leaving, blur and Esc close it", () => {
    expect(nextOpen(false, "enter")).toBe(true);
    expect(nextOpen(false, "focus")).toBe(true);
    expect(nextOpen(true, "leave")).toBe(false);
    expect(nextOpen(true, "blur")).toBe(false);
    expect(nextOpen(true, "escape")).toBe(false);
    expect(nextOpen(true, "toggle")).toBe(false);
    expect(nextOpen(false, "toggle")).toBe(true);
  });

  test("the glossary explains every term the app's help links to", () => {
    const ids = GLOSSARY.map((entry) => entry.id);
    for (const id of [
      "ism-release",
      "classification",
      "control",
      "evidence",
      "chunk",
      "embeddings",
      "search-index",
      "map",
      "gaps",
      "proposal",
      "outcome",
      "rfi",
      "scope",
      "seal",
      "audit-log",
      "recovery-key",
      "hosted-provider",
    ])
      expect(ids).toContain(id);
    expect(new Set(ids).size).toBe(ids.length);
    for (const entry of GLOSSARY) expect(entry.means.length).toBeGreaterThan(20);
  });
});

describe("the layout (#255)", () => {
  test("the navigation groups list every screen once; setup only until it is done", () => {
    expect(NAV_GROUPS.map((group) => group.title)).toEqual([
      "Engagement",
      "Work",
      "Deliver",
      "App",
    ]);
    const done = navGroups(true).flatMap((group) => group.screens);
    expect([...done].sort()).toEqual([...SCREENS].sort());
    expect(done).not.toContain("setup");
    expect(navGroups(false)[0]?.screens[0]).toBe("setup");
  });

  test("every screen has an icon and a one-line description", () => {
    for (const screen of [...SCREENS, "setup" as const]) {
      expect(SCREEN_ICONS[screen]).toBeDefined();
      expect(SCREEN_INTROS[screen].length).toBeGreaterThan(20);
    }
  });

  test("optional fields fold under More options only when two or more would", () => {
    const text = (name: string, required = false): FieldSpec => ({
      kind: "text",
      name,
      label: name,
      ...(required ? { required: true } : {}),
    });
    const toggle = (name: string): FieldSpec => ({ kind: "toggle", name, label: name });
    expect(splitFields([text("a"), toggle("b")])).toEqual({
      main: [text("a"), toggle("b")],
      more: [],
    });
    // A form whose switches list what they stand for is there to be read, so it is never folded.
    const listed = [toggle("a"), { ...toggle("b"), items: ["docs/a.md"] }, toggle("c"), text("d")];
    expect(splitFields(listed as FieldSpec[]).more).toEqual([]);
    const split = splitFields([text("a"), text("b", true), toggle("c"), text("d")]);
    expect(split.main.map((field) => field.name)).toEqual(["a", "b"]);
    expect(split.more.map((field) => field.name)).toEqual(["c", "d"]);
  });
});

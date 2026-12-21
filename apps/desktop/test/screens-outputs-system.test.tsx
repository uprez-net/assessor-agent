import { describe, expect, test } from "bun:test";
import { AaErrorCode, exitCodeFor, type GuiActionSpec } from "@aa/core";
import { renderToStaticMarkup } from "react-dom/server";
import { errorView } from "#src/kit/errors.ts";
import { writtenTo } from "#src/screens/ActionPanel.tsx";
import { OutputsScreen } from "#src/screens/OutputsScreen.tsx";
import { SystemScreen } from "#src/screens/SystemScreen.tsx";
import { AppContext } from "#src/shell/context.ts";
import { AppController } from "#src/state/controller.ts";
import { fakeTransport, memoryStorage } from "./support.ts";

const spec = (id: string, engagement = true): GuiActionSpec => ({
  id,
  title: `Title of ${id}`,
  group: "x",
  fields: [],
  engagement,
  cancellable: false,
});

const draw = (Screen: () => React.ReactNode, ids: string[]) => {
  const app = new AppController(fakeTransport(), memoryStorage());
  app.state.set((state) => ({
    ...state,
    actions: ids.map((id) => spec(id, !["doctor", "support"].includes(id))),
  }));
  return renderToStaticMarkup(
    <AppContext.Provider value={app}>
      <Screen />
    </AppContext.Provider>,
  );
};

describe("outputs", () => {
  test("every aa output command has a place", () => {
    const html = draw(OutputsScreen, [
      "export",
      "seal",
      "seal-verify",
      "audit-verify",
      "audit-export",
    ]);
    for (const label of [
      "Export",
      "Seal",
      "Check a pack",
      "Check the audit log",
      "Export the audit trail",
    ])
      expect(html).toContain(`>${label}</button>`);
  });
  test("Reveal in folder shows only the folder or file the assessor chose", () => {
    expect(writtenTo({ out: " /tmp/pack " })).toBe("/tmp/pack");
    expect(writtenTo({ folder: "/tmp/sealed" })).toBe("/tmp/sealed");
    expect(writtenTo({ partial: true })).toBeNull();
  });
});

describe("system", () => {
  test("doctor, the issue report, the keys and the versions; nothing is sent", () => {
    const html = draw(SystemScreen, ["doctor", "support"]);
    expect(html).toContain("Check this computer");
    expect(html).toContain("Prepare an issue report");
    expect(html).toContain("Nothing is sent from the app");
    expect(html).toContain("Keys and commands");
  });

  test("every error code the engine can send has its own words, by its exit code", () => {
    for (const code of AaErrorCode.options) {
      const exitCode = exitCodeFor(code);
      if (exitCode !== 1 && exitCode !== 2 && exitCode !== 3) continue;
      const view = errorView({ code, exitCode, message: "Fixed message" });
      expect(view.heading.length).toBeGreaterThan(0);
      expect(view.next.length).toBeGreaterThan(0);
      expect(view.message).toBe(`Fixed message (${code})`);
      expect(view.kind).toBe(({ 1: "user", 2: "security", 3: "internal" } as const)[exitCode]);
      expect(view.report).toBe(exitCode === 3);
    }
  });
});

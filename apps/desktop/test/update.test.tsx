import { describe, expect, test } from "bun:test";
import type { UpdateReport } from "@aa/core";
import { renderToStaticMarkup } from "react-dom/server";
import { AppDialogs } from "#src/kit/AppDialogs.tsx";
import { UpdateBanner } from "#src/screens/home/UpdateBanner.tsx";
import { notesBlocks } from "#src/screens/system/release-notes.ts";
import { UpdatePanel } from "#src/screens/system/UpdatePanel.tsx";
import { AppContext } from "#src/shell/context.ts";
import { AppController } from "#src/state/controller.ts";
import { DEFAULT_SETTINGS, SETTINGS_KEY, type Settings } from "#src/state/settings.ts";
import { fakeTransport, memoryStorage, settle } from "./support.ts";

const REPORT: UpdateReport = {
  current: "0.6.2",
  status: "available",
  latest: "0.7.0",
  releases: [
    { version: "0.7.0", publishedAt: "2026-12-25T00:00:00Z", notes: "### Added\n\n- **Updates**" },
    { version: "0.6.3", notes: "- <img src=x> [a](https://example.invalid)" },
  ],
  installer: "pkg",
  downloadBytes: 50_000_000,
  page: "https://github.com/uprez-net/assessor-agent/releases/tag/v0.7.0",
};

function start(report: UpdateReport = REPORT, settings: Partial<Settings> = {}) {
  const transport = fakeTransport();
  transport.reply = (request) =>
    request.request === "update.check"
      ? [{ event: "update", report }]
      : request.request === "listEngagements"
        ? [{ event: "engagements", items: [] }]
        : [];
  const saved = JSON.stringify({ ...DEFAULT_SETTINGS, setupDone: true, ...settings });
  const app = new AppController(transport, memoryStorage({ [SETTINGS_KEY]: saved }));
  const draw = (Screen: () => React.ReactNode) =>
    renderToStaticMarkup(
      <AppContext.Provider value={app}>
        <Screen />
      </AppContext.Provider>,
    );
  return { app, transport, draw };
}

describe("a changelog as the Updates panel draws it", () => {
  test("headings, wrapped list items and paragraphs, with the marks dropped", () => {
    const notes = "v1 adds\nthings.\n\n### Fixed\n\n- **One** `aa`\n  goes on (#1)\n- Two\n\nLast.";
    expect(notesBlocks(notes)).toEqual([
      { kind: "text", text: "v1 adds things." },
      { kind: "heading", text: "Fixed" },
      { kind: "list", items: ["One aa goes on (#1)", "Two"] },
      { kind: "text", text: "Last." },
    ]);
    expect(notesBlocks("")).toEqual([]);
  });
});

describe("updates in the desktop app (decision 0014)", () => {
  test("GitHub is asked at start only when the setting is on", async () => {
    const off = start();
    await off.app.boot();
    expect(off.transport.sent.map((r) => r.request)).not.toContain("update.check");
    const on = start(REPORT, { checkUpdates: true });
    await on.app.boot();
    await settle();
    expect(on.transport.sent.filter((r) => r.request === "update.check")).toHaveLength(1);
    expect(on.draw(UpdateBanner)).toContain("Version 0.7.0 is available");
    on.app.ui.set((ui) => ({ ...ui, updateHidden: true }));
    expect(on.draw(UpdateBanner)).toBe("");
  });

  test("the panel shows every release's changes as text, and offers the update", async () => {
    const { app, draw } = start();
    expect(draw(UpdatePanel)).toContain("Check for updates");
    expect(draw(UpdatePanel)).not.toContain("Update to");
    await app.checkUpdates();
    const html = draw(UpdatePanel);
    expect(html).toContain("Update to 0.7.0");
    expect(html).toContain("Version 0.7.0, 2026-12-25");
    expect(html).toContain("<li>Updates</li>");
    expect(html).toContain("&lt;img src=x&gt; [a](https://example.invalid)");
    expect(html).not.toContain("<a ");
  });

  test("a copy no installer placed, and a release still waiting for its files, offer no button", async () => {
    const byHand = start({ ...REPORT, installer: null });
    await byHand.app.checkUpdates();
    expect(byHand.draw(UpdatePanel)).toContain("get the new version from the release page");
    expect(byHand.draw(UpdatePanel)).not.toContain("Update to");
    const pending = start({ ...REPORT, status: "pending" });
    await pending.app.checkUpdates();
    expect(pending.draw(UpdatePanel)).toContain("try again later");
    expect(pending.draw(UpdatePanel)).not.toContain("Update to");
    expect(pending.draw(UpdateBanner)).toBe("");
  });

  test("once installed it asks to close the app; on Windows it closes itself for the installer", async () => {
    const ended = (outcome: UpdateReport["outcome"]) => {
      const { app, transport, draw } = start();
      const data = { ...REPORT, outcome };
      transport.line({ event: "result", requestId: 1, actionId: "update", title: "Updates", data });
      return { app, transport, draw };
    };
    const installed = ended("installed");
    expect(installed.draw(AppDialogs)).toContain("Version 0.7.0 is installed");
    expect(installed.draw(UpdatePanel)).not.toContain("Update to");
    expect(installed.transport.stops).toEqual([]);
    expect(ended("started").transport.stops).toEqual([true]);
    expect(ended(undefined).transport.stops).toEqual([]);
  });
});

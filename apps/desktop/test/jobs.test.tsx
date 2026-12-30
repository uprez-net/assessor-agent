import { describe, expect, test } from "bun:test";
import { EngagementId, type GuiActionSpec } from "@aa/core";
import { renderToStaticMarkup } from "react-dom/server";
import { ActionPanel } from "#src/screens/ActionPanel.tsx";
import { Conversation } from "#src/screens/ask/Conversation.tsx";
import { AppContext } from "#src/shell/context.ts";
import { WorkStrip } from "#src/shell/WorkStrip.tsx";
import { blockedBy } from "#src/state/blocked.ts";
import { AppController } from "#src/state/controller.ts";
import { fakeTransport, memoryStorage, settle } from "./support.ts";

/** Jobs side by side in the app (#302): the strip, Stop, and which buttons are off and why. */

const spec = (id: string, more: Partial<GuiActionSpec> = {}): GuiActionSpec => ({
  id,
  title: `Title of ${id}`,
  group: "Analysis",
  fields: [],
  engagement: true,
  cancellable: more.lane === "background",
  ...more,
});
const MAP = spec("map", { lane: "background", turn: "map" });
const GAPS = spec("gaps", { lane: "background", turn: "gaps" });
const SEARCH = spec("search", { lane: "beside", turn: "search" });
const EXPORT = spec("export", { lane: "alone", turn: "export" });
const RFI = spec("rfi-add", { lane: "beside", turn: "rfi", backgroundIf: "fromGaps" });

const header = (id: string) => ({
  event: "header",
  engagement: { id: EngagementId.parse(id), name: "N", classification: "P", ismVersion: "2000.06" },
  segments: [],
});
const FIRST = "01a296a5-65be-77f4-8108-b822e0599c1d";
const OTHER = "01a296a5-65be-77f4-8108-b822e0599c1e";

function openApp() {
  const transport = fakeTransport();
  const app = new AppController(transport, memoryStorage());
  app.state.set((state) => ({ ...state, actions: [MAP, GAPS, SEARCH, EXPORT, RFI] }));
  transport.line(header(FIRST));
  /** The engine's words for the work of request `id`. */
  const work = (id: number, action: GuiActionSpec) =>
    transport.line({
      event: "work",
      requestId: id,
      title: action.title,
      cancellable: action.cancellable,
      job: { lane: action.lane, turn: action.turn },
    });
  const end = (id: number, failed = false) => {
    transport.line({ event: "workEnded", requestId: id, failed });
    transport.line({ event: "done", requestId: id });
  };
  const html = (node: React.ReactNode) =>
    renderToStaticMarkup(<AppContext.Provider value={app}>{node}</AppContext.Provider>);
  return { transport, app, work, end, html };
}
const RUNNING = "&quot;Title of map&quot; is still running";

describe("the strip", () => {
  test("shows each job with its own progress, and Stop names the job it stops", async () => {
    const { transport, app, work, html } = openApp();
    work(4, MAP);
    work(5, SEARCH);
    transport.line({ event: "progress", requestId: 4, done: 3, total: 40 });
    const strip = html(<WorkStrip />);
    expect(strip).toContain("(3 of 40)");
    expect(strip.match(/<li/g)).toHaveLength(2);
    expect(strip.match(/Stop</g)).toHaveLength(1);
    app.stop(4);
    await settle();
    expect(transport.sent.at(-1)).toMatchObject({ request: "cancel", job: 4 });
    expect(html(<WorkStrip />)).toContain("Stopping after the step in hand");
  });
});

describe("buttons while a map runs", () => {
  test("only what conflicts is off, and says what runs", () => {
    const { work, html } = openApp();
    work(4, MAP);
    for (const actionId of ["gaps", "export"]) {
      const panel = html(<ActionPanel actionId={actionId} />);
      expect(panel).toMatch(/<button[^>]* disabled=""/);
      expect(panel).toContain(RUNNING);
    }
    expect(html(<ActionPanel actionId="search" />)).not.toMatch(/ disabled=""/);
    expect(html(<Conversation />)).not.toContain(RUNNING);
    // Its own panel is off too, but the strip already says why.
    const own = html(<ActionPanel actionId="map" />);
    expect(own).toMatch(/ disabled=""/);
    expect(own).not.toContain(RUNNING);
  });

  test("a form is off only for the values that conflict", () => {
    const { app, work, html } = openApp();
    const fromGaps = { kind: "toggle", name: "fromGaps", label: "From the gaps" } as const;
    app.state.set((state) => ({ ...state, actions: [{ ...RFI, fields: [fromGaps] }] }));
    work(4, MAP);
    expect(html(<ActionPanel actionId="rfi-add" />)).not.toContain(RUNNING);
    const panel = html(<ActionPanel actionId="rfi-add" initial={{ fromGaps: true }} />);
    expect(panel).toContain(RUNNING);
  });

  test("a quick read turns nothing off", () => {
    const { transport, app } = openApp();
    const read = { event: "work", requestId: 9, title: "Listing", cancellable: false };
    transport.line({ ...read, job: { lane: "beside" } });
    expect(blockedBy(app.state.get().jobs, { lane: "alone" })).toBeNull();
    transport.line({ ...read, requestId: 10, job: { lane: "alone" } });
    expect(blockedBy(app.state.get().jobs, { lane: "beside" })?.why).toContain('"Listing"');
  });
});

describe("what a run gives back", () => {
  test("only its own output, though another job wrote meanwhile", async () => {
    const { transport, app, work, end } = openApp();
    const [map, search] = [app.runShown(MAP, {}), app.runShown(SEARCH, {})];
    const [first, second] = transport.sent.map((r) => r.id as number);
    if (first === undefined || second === undefined) throw new Error("not sent side by side");
    work(first, MAP);
    work(second, SEARCH);
    const output = (requestId: number, text: string) =>
      transport.line({ event: "output", requestId, title: "Result", text, tone: "plain" });
    output(first, "map text");
    output(second, "search text");
    end(second);
    expect((await search)?.output.map((entry) => entry.text)).toEqual(["search text"]);
    output(first, "more map text");
    end(first);
    expect((await map)?.output.map((entry) => entry.text)).toEqual(["map text", "more map text"]);
  });

  test("a background result waits on its screen, with a notice, until the engagement locks", async () => {
    const { transport, app, end, html } = openApp();
    const map = app.runShown(MAP, {});
    transport.line({ event: "output", requestId: 1, title: "Map", text: "mapped", tone: "plain" });
    end(1);
    await map;
    expect(html(<ActionPanel actionId="map" />)).toContain("mapped");
    expect(app.state.get().log.at(-1)).toMatchObject({
      text: "Title of map. The result is under Analysis.",
      tone: "success",
    });
    transport.line({ event: "locked", reason: "user" });
    transport.line(header(FIRST));
    expect(html(<ActionPanel actionId="map" />)).not.toContain("mapped");
  });

  test("a job that ends as its engagement locks shows nothing on the next one", async () => {
    const { transport, app, end } = openApp();
    const map = app.runShown(MAP, {});
    transport.line({ event: "locked", reason: "idle" });
    transport.line(header(OTHER));
    end(1);
    expect(await map).toBeNull();
    expect(app.ui.get().finished).toEqual({});
  });

  test("work that failed is not announced as done", async () => {
    const { app, end } = openApp();
    const map = app.runShown(MAP, {});
    end(1, true);
    await map;
    expect(app.state.get().log).toEqual([]);
  });
});

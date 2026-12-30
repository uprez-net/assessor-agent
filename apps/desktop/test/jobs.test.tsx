import { describe, expect, test } from "bun:test";
import { EngagementId, type GuiActionSpec } from "@aa/core";
import { renderToStaticMarkup } from "react-dom/server";
import { PaletteForm } from "#src/kit/Palette.tsx";
import { WorkPanel } from "#src/kit/WorkPanel.tsx";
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

describe("the card of the work in hand", () => {
  const stage = (n: number) => ({ label: `Asking the model again (call ${n})`, startedAt: n });
  const work = {
    title: "Map evidence to controls",
    cancellable: true,
    startedAt: 0,
    stages: Array.from({ length: 200 }, (_, n) => stage(n)),
    stopping: false,
  };
  const draw = (more: object = {}) =>
    renderToStaticMarkup(<WorkPanel work={{ ...work, ...more }} now={1_000} onStop={() => {}} />);

  test("shows the stage in hand, and folds every earlier one", () => {
    const [head = "", folded = ""] = draw().split("<details");
    expect(head).toContain("(call 199)");
    expect(head).not.toContain("(call 198)");
    expect(head).toContain("Stop");
    expect(folded).toContain("Steps (200)");
    expect(folded).not.toMatch(/^[^>]* open/);
  });

  test("always has a progress bar, with a count once there is one", () => {
    expect(draw()).toMatch(/<progress aria-label="[^"]+"><\/progress>/);
    const counted = draw({ progress: { done: 3, total: 12 } });
    expect(counted).toContain('max="12" value="3"');
    expect(counted).toContain("3 of 12");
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
  });

  test("the palette keeps an action that conflicts from running, and says why", () => {
    const { app, work, html } = openApp();
    work(4, MAP);
    const form = html(
      <PaletteForm
        action={EXPORT}
        blocked={() => blockedBy(app.state.get().jobs, { lane: "alone" })}
        onRun={() => {}}
        onClose={() => {}}
      />,
    );
    expect(form).toMatch(/<button[^>]* disabled=""/);
    expect(form).toContain(RUNNING);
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

  test("a question waits for the answer before it, and says so", () => {
    const { work, html } = openApp();
    work(4, { ...SEARCH, title: "Answering from the evidence", turn: "ask" });
    expect(html(<Conversation />)).toContain(
      "&quot;Answering from the evidence&quot; is still running",
    );
  });

  test("a second search is held without a word: the first is over before it is read", () => {
    const { app, work } = openApp();
    work(4, SEARCH);
    const search = { lane: "beside", turn: "search" } as const;
    expect(blockedBy(app.state.get().jobs, search)).toEqual({ why: null });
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
    const [map, search] = [app.runEach(MAP, [{}]), app.runShown(SEARCH, {})];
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
    expect((await map)?.[0]?.output.map((entry) => entry.text)).toEqual([
      "map text",
      "more map text",
    ]);
  });

  test("a background result waits on its screen, with a notice, until the engagement locks", async () => {
    const { transport, app, end, html } = openApp();
    const map = app.runShown(MAP, {});
    transport.line({ event: "output", requestId: 1, title: "Map", text: "mapped", tone: "plain" });
    end(1);
    // Kept for its screen, so the caller has nothing to show over what the assessor does now.
    expect(await map).toBeNull();
    expect(html(<ActionPanel actionId="map" />)).toContain("mapped");
    expect(app.state.get().log.at(-1)).toMatchObject({
      text: '"Title of map" has finished. The result is under Analysis.',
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
    expect(app.ui.get().finished.map).toBeUndefined();
  });

  test("nothing of it is left once the engine dies, though no lock event came", async () => {
    const { transport, app, end } = openApp();
    const map = app.runShown(MAP, {});
    end(1);
    await map;
    expect(app.ui.get().finished.map).toBeDefined();
    transport.status({ state: "running", restarted: true });
    expect(app.ui.get()).toMatchObject({ finished: {}, ran: null });
  });

  test("nothing of it is left on another data folder, though the engine never said it locked", async () => {
    const { transport, app, end } = openApp();
    const map = app.runShown(MAP, {});
    end(1);
    await map;
    const running = app.runShown(GAPS, {});
    transport.reply = () => [];
    await app.changeDataDir("E:/synthetic-folder");
    expect(await running).toBeNull();
    expect(app.state.get().engagement).toBeNull();
    expect(app.ui.get()).toMatchObject({ finished: {}, ran: null });
    expect(app.ui.get().finished.map).toBeUndefined();
  });

  test("a failure is announced, and takes the place of the last result", async () => {
    const { transport, app, end, html } = openApp();
    const output = (requestId: number, text: string, tone: string) =>
      transport.line({ event: "output", requestId, title: "Map", text, tone });
    const first = app.runShown(MAP, {});
    output(1, "first map", "plain");
    end(1);
    await first;
    const second = app.runShown(MAP, {});
    output(2, "it broke", "error");
    end(2, true);
    await second;
    const panel = html(<ActionPanel actionId="map" />);
    expect(panel).toContain("it broke");
    expect(panel).not.toContain("first map");
    expect(app.state.get().log.at(-1)).toMatchObject({
      text: '"Title of map" has failed. The reason is under Analysis.',
      tone: "error",
    });
  });

  test("requests raised from the gaps are kept too, one raised by hand is the panel's", async () => {
    const { app, end } = openApp();
    const fromGaps = app.runShown(RFI, { fromGaps: true });
    end(1);
    expect(await fromGaps).toBeNull();
    expect(app.ui.get().finished["rfi-add"]?.runs).toHaveLength(1);
    const byHand = app.runShown(RFI, { fromGaps: false });
    end(2);
    expect((await byHand)?.failed).toBe(false);
    expect(app.ui.get().finished["rfi-add"]).toBeUndefined();
  });

  test("Stop ends a run of several, and is not told as done", async () => {
    const { transport, app, work, end } = openApp();
    const runs = app.runEach(MAP, [{ n: "1" }, { n: "2" }, { n: "3" }]);
    work(1, MAP);
    end(1);
    await settle();
    work(2, MAP);
    app.stop(2);
    end(2);
    expect((await runs)?.map((ran) => ran.stopped)).toEqual([false, true]);
    expect(transport.sent.filter((r) => r.request === "runAction")).toHaveLength(2);
    expect(app.ui.get().finished.map).toMatchObject({ asked: 3, runs: [{}, {}] });
    expect(app.state.get().log.at(-1)).toMatchObject({
      text: '"Title of map" has stopped. What it did is under Analysis.',
      tone: "info",
    });
  });

  test("work that locks the engagement itself still shows its error", async () => {
    const { transport, app, end } = openApp();
    const update = app.runShown(EXPORT, {});
    transport.line({ event: "locked", reason: "user" });
    transport.line({
      event: "error",
      requestId: 1,
      code: "USER_CONFLICT",
      exitCode: 1,
      message: "The installer did not start",
    });
    end(1);
    const ran = await update;
    expect(ran?.failed).toBe(true);
    expect(ran?.reply.errors).toHaveLength(1);
  });
});

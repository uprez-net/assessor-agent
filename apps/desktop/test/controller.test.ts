import { describe, expect, test } from "bun:test";
import { AppController } from "#src/state/controller.ts";
import { DEFAULT_SETTINGS, SETTINGS_KEY } from "#src/state/settings.ts";
import { fakeTransport, memoryStorage, settle } from "./support.ts";

const done = {
  [SETTINGS_KEY]: JSON.stringify({ ...DEFAULT_SETTINGS, setupDone: true, idleMinutes: 20 }),
};

describe("the app controller", () => {
  test("boots the engine: idle minutes from the settings, then the actions and the engagements", async () => {
    const transport = fakeTransport({
      launch: { engagement: "01a296a5-65be-77f4-8108-b822e0599c1d" },
    });
    transport.reply = (request) =>
      request.request === "listEngagements" ? [{ event: "engagements", items: [] }] : [];
    const app = new AppController(transport, memoryStorage(done));
    await app.boot();
    expect(transport.sent.map((r) => r.request)).toEqual([
      "setIdleMinutes",
      "listActions",
      "listEngagements",
    ]);
    expect(transport.sent[0]).toMatchObject({ minutes: 20 });
    expect(app.state.get().engine).toMatchObject({ state: "running", appVersion: "9.9.9" });
    expect(app.ui.get().launchEngagement).toBe("01a296a5-65be-77f4-8108-b822e0599c1d");
    expect(app.ui.get().screen).toBe("home");
  });

  test("a first launch opens setup; a version mismatch says which versions were found", async () => {
    const app = new AppController(
      fakeTransport({}, { state: "mismatch", app: "0.3.0", sidecar: "0.2.2" }),
      memoryStorage(),
    );
    expect(app.ui.get().screen).toBe("setup");
    await app.boot();
    expect(app.state.get().engine).toMatchObject({
      state: "mismatch",
      detail: "app 0.3.0, engine 0.2.2",
    });
  });

  test("the engine dying once locks the views; a second death asks to restart", async () => {
    const transport = fakeTransport();
    transport.reply = () => [];
    const app = new AppController(transport, memoryStorage(done));
    await app.boot();
    transport.line({
      event: "header",
      engagement: {
        id: "01a296a5-65be-77f4-8108-b822e0599c1d",
        name: "N",
        classification: "P",
        ismVersion: "2000.06",
      },
      segments: [],
    });
    transport.status({ state: "running", restarted: true });
    expect(app.state.get()).toMatchObject({
      engagement: null,
      locked: "exit",
      engine: { restarted: true },
    });
    transport.status({ state: "stopped" });
    expect(app.ui.get().dialog).toEqual({ kind: "engineStopped" });
  });

  test("closing with work running asks first; otherwise quit locks through the engine", async () => {
    const transport = fakeTransport();
    const app = new AppController(transport, memoryStorage(done));
    transport.line({ event: "work", title: "Ingest", cancellable: true });
    transport.close();
    expect(app.ui.get().dialog).toEqual({ kind: "closeWhileWorking" });
    transport.line({ event: "workEnded", failed: false });
    transport.close();
    await settle();
    expect(transport.stops).toEqual([true]);
  });

  test("menu Lock and Switch send lock requests", async () => {
    const transport = fakeTransport();
    transport.reply = () => [];
    const app = new AppController(transport, memoryStorage(done));
    transport.menu("lock");
    await settle();
    transport.menu("switch");
    await settle();
    expect(transport.sent.map((r) => [r.request, r.switching])).toEqual([
      ["lock", undefined],
      ["lock", true],
    ]);
    transport.menu("about");
    expect(app.ui.get().dialog).toEqual({ kind: "about" });
  });

  test("dismissing a notice takes away that one only", async () => {
    const transport = fakeTransport();
    transport.reply = () => [];
    const app = new AppController(transport, memoryStorage(done));
    await app.boot();
    for (const text of ["one", "two"]) transport.line({ event: "notice", text, tone: "info" });
    const [first] = app.state.get().log;
    app.dismiss(first?.id ?? -1);
    expect(app.state.get().log.map((entry) => entry.text)).toEqual(["two"]);
  });

  test("Clear conversation empties it and has the engine drop its follow-up turns", async () => {
    const transport = fakeTransport();
    transport.reply = () => [];
    const app = new AppController(transport, memoryStorage(done));
    app.state.set((state) => ({
      ...state,
      conversation: [{ id: 1, question: "Synthetic question?", errors: [], pending: false }],
    }));
    app.clearConversation();
    await settle();
    expect(app.state.get().conversation).toEqual([]);
    expect(transport.sent.map((r) => r.request)).toEqual(["clearConversation"]);
  });
});

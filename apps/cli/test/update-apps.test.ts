import { afterEach, describe, expect, setDefaultTimeout, test } from "bun:test";
import { rm } from "node:fs/promises";
import { fixtureAssets } from "@aa/controls/testing";
import { UpdateReport } from "@aa/core";
import { nonInteractivePrompter } from "#src/prompt/prompter.ts";
import { auditTrail, newWorld, type World } from "./engagement-support.ts";
import { type GuiDriver, resultOf, startGui } from "./gui-support.ts";
import { type Assessor, drivenTerminal, opened, until } from "./tui-support.ts";
import { type FakeHost, fakeHost, NEXT, release } from "./update-support.ts";

setDefaultTimeout(30_000);

/** `/update` in the terminal app and the desktop app's engine (decision 0014). */

let world: World | undefined;
let gui: GuiDriver | undefined;
afterEach(async () => {
  if (gui !== undefined) await gui.close();
  gui = undefined;
  if (world !== undefined) await rm(world.dataRoot, { recursive: true, force: true });
  world = undefined;
});

async function terminalApp(
  updates: FakeHost,
  drive: (assessor: Assessor) => Promise<void>,
  env: Record<string, string> = {},
) {
  world = await newWorld();
  const { engagementId } = await world.init();
  const appTerminal = drivenTerminal(drive);
  const run = await world.run(["tui", "--engagement", engagementId], { appTerminal, updates, env });
  if (appTerminal.failure() !== undefined) throw appTerminal.failure();
  const trail = await auditTrail(world, engagementId);
  return { run, locks: trail.filter((entry) => entry.action === "engagement.locked") };
}

describe("the terminal app", () => {
  test("/update shows what changed, asks, then installs once the engagement is locked", async () => {
    const updates = fakeHost();
    const { run, locks } = await terminalApp(updates, async (a) => {
      await opened(a);
      a.controller.invoke("update", {});
      await a.choose(`Update from 0.6.0 to ${NEXT}?`, true);
      expect(a.transcript()).toContain(`What ${NEXT} brings`);
      await until(a.store, () => a.store.get().closed, "the app to close itself");
      expect(updates.installs).toEqual([]);
    });
    expect(updates.installs.map((i) => i.options.terminal)).toEqual([true]);
    expect(run.stdout).toContain(`Version ${NEXT} is installed.`);
    expect(locks.map((entry) => entry.payload)).toContainEqual(
      expect.objectContaining({ reason: "exit" }),
    );
  });

  test("a no leaves the app open and downloads nothing", async () => {
    const updates = fakeHost();
    await terminalApp(updates, async (a) => {
      await opened(a);
      a.controller.invoke("update", {});
      await a.choose("Update from", false);
      await a.idle();
      expect(a.store.get().closed).toBe(false);
      a.controller.quit();
    });
    expect(updates.asked).toEqual([]);
    expect(updates.installs).toEqual([]);
  });

  test("a release that does not verify says so and keeps the app open", async () => {
    const serve = (_file: string, bytes: Uint8Array) => bytes.map((byte) => byte ^ 1);
    const updates = fakeHost({ serve });
    await terminalApp(updates, async (a) => {
      await opened(a);
      a.controller.invoke("update", {});
      await a.choose("Update from", true);
      await a.idle();
      expect(a.transcript()).toContain("SECURITY_UPDATE_REFUSED");
      expect(a.store.get().closed).toBe(false);
      a.controller.quit();
    });
    expect(updates.installs).toEqual([]);
  });

  test("GitHub is not asked at start unless AA_UPDATE_CHECK is 1; then a notice says so", async () => {
    const quiet = fakeHost();
    await terminalApp(quiet, async (a) => {
      await opened(a);
      a.controller.quit();
    });
    expect(quiet.listed()).toBe(0);
    await rm(world?.dataRoot ?? "", { recursive: true, force: true });
    const asking = fakeHost();
    const start = async (a: Assessor) => {
      await opened(a);
      const notice = `Version ${NEXT} is available (this is 0.6.0). Type /update`;
      await until(a.store, () => a.transcript().includes(notice), "the update notice");
      a.controller.quit();
    };
    await terminalApp(asking, start, { AA_UPDATE_CHECK: "1" });
    expect(asking.listed()).toBe(1);
  });
});

async function desktopApp(updates: FakeHost): Promise<GuiDriver> {
  world = await newWorld();
  const { keyStore, env, dataRoot } = world;
  const assets = fixtureAssets("2000.01", "2000.06");
  const deps = { assets, keyStore, env, prompter: nonInteractivePrompter, updates };
  gui = startGui(deps, dataRoot);
  await gui.next("ready");
  return gui;
}

describe("the desktop app's engine", () => {
  test("starting it asks nothing; update.check reports the releases", async () => {
    const updates = fakeHost({ releases: [release(NEXT), release("0.6.1")] });
    const app = await desktopApp(updates);
    expect(updates.listed()).toBe(0);
    await app.request({ request: "update.check" });
    const { report } = await app.next("update");
    expect(report.releases.map((r) => r.version)).toEqual([NEXT, "0.6.1"]);
    expect(updates.asked).toEqual([]);
  });

  test("a failed check is an error for that request", async () => {
    const app = await desktopApp(fakeHost({ offline: true }));
    const events = await app.request({ request: "update.check" });
    expect(events.map((event) => event.event)).toEqual(["error", "done"]);
  });

  test("the update action asks, verifies, installs with the system's dialog, and says so", async () => {
    const updates = fakeHost();
    const app = await desktopApp(updates);
    const from = app.events.length;
    const id = app.send({ request: "runAction", actionId: "update", fields: {} });
    const { prompt } = await app.next("prompt");
    expect(prompt.title).toBe(`Update from 0.6.0 to ${NEXT}?`);
    app.send({
      request: "answerPrompt",
      promptId: prompt.promptId,
      answer: { ok: true, value: true },
    });
    await app.next("done", (event) => event.requestId === id, from);
    const results = app.events.slice(from).filter((event) => event.event === "result");
    expect(UpdateReport.parse(resultOf(results.slice(-1), "update")).outcome).toBe("installed");
    expect(updates.installs.map((i) => i.options.terminal)).toEqual([false]);
  });
});

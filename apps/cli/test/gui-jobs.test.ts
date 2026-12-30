import { afterEach, beforeEach, describe, expect, setDefaultTimeout, test } from "bun:test";
import { rm } from "node:fs/promises";
import { GUI_REQUEST_JOBS, type GuiEvent, type GuiEventOf, jobsConflict } from "@aa/core";
import { type MockModelServer, mockModelServer, syntheticModel } from "@aa/llm/testing";
import { tempDataRoot } from "@aa/store/testing";
import { SECRET_PROMPTS } from "#src/engagement/secrets.ts";
import { createJobs } from "#src/gui/jobs.ts";
import { LOCKING } from "#src/gui/session.ts";
import { TUI_ACTIONS } from "#src/tui/actions/index.ts";
import { workRunner } from "#src/tui/work.ts";
import { auditTrail } from "./engagement-support.ts";
import {
  createAndUnlock,
  type GuiDriver,
  guiWorld,
  heldRun,
  manualTimer,
  resultOf,
  startGui,
} from "./gui-support.ts";
import { evidencePack } from "./ingest-support.ts";
import { PACK } from "./rules-support.ts";

/** Jobs side by side in the desktop engine (#302). */
setDefaultTimeout(60_000);

let server: MockModelServer;
let dataRoot = "";
let gui: GuiDriver | undefined;
beforeEach(async () => {
  server = mockModelServer();
  dataRoot = await tempDataRoot();
});
afterEach(async () => {
  if (gui !== undefined) await gui.close();
  gui = undefined;
  server.stop();
  await rm(dataRoot, { recursive: true, force: true });
});

const errorsOf = (events: readonly GuiEvent[]) =>
  events.filter((event): event is GuiEventOf<"error"> => event.event === "error");

/** The engine with the synthetic pack ingested and a map holding at its second control. */
async function mapping() {
  const clock = manualTimer();
  const { deps, world } = guiWorld(dataRoot, { timer: clock.timer });
  const driver = startGui(deps, dataRoot);
  gui = driver;
  const id = await createAndUnlock(driver, server.baseUrl);
  const run = (actionId: string, fields = {}) =>
    driver.request({ request: "runAction", actionId, fields });
  await run("ingest", { path: await evidencePack(PACK) });
  const map = await heldRun(driver, server, "map", { before: [syntheticModel(true)] });
  return { driver, world, id, run, map, fire: clock.fire };
}

/** Opens the review screen, answering its question; returns the review's request id. */
async function openReview(driver: GuiDriver) {
  const from = driver.events.length;
  const id = driver.send({ request: "runAction", actionId: "review", fields: {} });
  const { prompt } = await driver.next("prompt", (event) => event.requestId === id, from);
  const answer = { ok: true, value: "Synthetic Assessor" } as const;
  await driver.request({ request: "answerPrompt", promptId: prompt.promptId, answer });
  await driver.next("review", () => true, from);
  return id;
}

describe("while a map runs in the background", () => {
  test("reading, searching and noting go on, and each job's events name its request", async () => {
    const { driver, run, map } = await mapping();
    const from = driver.events.length;
    const listed = await driver.request({ request: "evidence.list" });
    expect(listed.some((event) => event.event === "evidence")).toBe(true);
    const [found, added] = await Promise.all([
      run("search", { query: "access", keywordOnly: true }),
      run("memory-add", { text: "A synthetic note", kind: "note", controls: "" }),
    ]);
    expect(resultOf(found, "search")).toMatchObject({ mode: "keyword" });
    expect(resultOf(added, "memory-add")).toBeDefined();
    const works = driver.events.slice(from).filter((event) => event.event === "work");
    expect(new Set(works.map((event) => event.requestId)).size).toBe(3);
    // Nothing they did ended the map, or was said in its name.
    expect(driver.events.slice(from).some((event) => event.requestId === map.id)).toBe(false);

    await driver.request({ request: "cancel", job: map.id });
    await map.ended;
    map.release();
    expect(resultOf(driver.events.slice(map.from), "map")).toMatchObject({
      notAssessed: expect.any(Number),
    });
  });

  test("a second long job and work that must run alone are refused, saying what runs", async () => {
    const { driver, run, map } = await mapping();
    for (const actionId of ["index-rebuild", "gaps", "export", "scope-set"]) {
      const [error] = errorsOf(await run(actionId));
      expect(error?.code).toBe("USER_CONFLICT");
      expect(error?.message).toContain('"Map evidence to controls" is still running');
      expect(error?.message).toContain("press Stop");
    }
    // Stop for another request leaves the map running.
    await driver.request({ request: "cancel", job: map.id + 1_000 });
    expect(errorsOf(await run("index-rebuild"))).toHaveLength(1);
    await driver.request({ request: "cancel" });
    await map.ended;
    map.release();
    expect(errorsOf(await run("scope-list"))).toEqual([]);
  });

  test("a lock waits for it, says so, and takes no new work until it has locked", async () => {
    const { driver, world, id, run, map } = await mapping();
    const review = await openReview(driver);
    await driver.request({ request: "lock" });
    // The review waits for the assessor alone, so the lock closes it.
    await driver.next("done", (event) => event.requestId === review);
    await driver.next("notice", (event) => event.text === LOCKING);
    expect(errorsOf(await run("memory-list")).map((error) => error.message)).toEqual([LOCKING]);
    expect(driver.events.some((event) => event.event === "locked")).toBe(false);
    await driver.request({ request: "cancel" });
    await driver.next("locked", (event) => event.reason === "user");
    map.release();
    await driver.close();
    gui = undefined;
    const actions = (await auditTrail(world, id)).map((entry) => entry.action);
    // Everything the map recorded came before the lock.
    expect(actions.lastIndexOf("rules.ran")).toBeLessThan(actions.lastIndexOf("engagement.locked"));
    expect(actions.lastIndexOf("model.called")).toBeLessThan(actions.lastIndexOf("rules.ran"));
  });

  test("the review's idle lock waits for it too", async () => {
    const { driver, map, fire } = await mapping();
    await openReview(driver);
    fire();
    await Bun.sleep(20);
    expect((await driver.request({ request: "evidence.list" })).map((e) => e.event)).toContain(
      "evidence",
    );
    await driver.request({ request: "cancel", job: map.id });
    await map.ended;
    map.release();
    fire();
    await driver.next("locked", (event) => event.reason === "idle");
  });
});

test("Lock with only the review open closes it and locks", async () => {
  const { deps } = guiWorld(dataRoot);
  gui = startGui(deps, dataRoot);
  await createAndUnlock(gui, server.baseUrl);
  await openReview(gui);
  await gui.request({ request: "lock" });
  await gui.next("locked", (event) => event.reason === "user");
  expect(gui.events.some((event) => event.event === "notice")).toBe(false);
});

test("Lock while a job asks a question cancels the question and locks", async () => {
  const { deps } = guiWorld(dataRoot);
  const driver = startGui(deps, dataRoot);
  gui = driver;
  await createAndUnlock(driver, server.baseUrl);
  const review = driver.send({ request: "runAction", actionId: "review", fields: {} });
  await driver.next("prompt", (event) => event.requestId === review);
  await driver.request({ request: "lock" });
  await driver.next("locked", (event) => event.reason === "user");
  expect(driver.events.some((event) => event.event === "review")).toBe(false);
});

test("Lock while the review loads: its screen never opens, and the engagement locks", async () => {
  const { deps } = guiWorld(dataRoot);
  const driver = startGui(deps, dataRoot);
  gui = driver;
  await createAndUnlock(driver, server.baseUrl);
  const review = driver.send({ request: "runAction", actionId: "review", fields: {} });
  const { prompt } = await driver.next("prompt", (event) => event.requestId === review);
  // Sent together, so the lock comes while the queue is still loading.
  const answer = { ok: true, value: "Synthetic Assessor" } as const;
  driver.send({ request: "answerPrompt", promptId: prompt.promptId, answer });
  driver.send({ request: "lock" });
  await driver.next("locked", (event) => event.reason === "user");
  expect(driver.events.some((event) => event.event === "review")).toBe(false);
});

test("two jobs ask at once, and each answer goes to its own", async () => {
  const { deps } = guiWorld(dataRoot);
  const driver = startGui(deps, dataRoot);
  gui = driver;
  await createAndUnlock(driver, server.baseUrl);
  const add = { text: "A synthetic note", kind: "note", controls: "" };
  const added = await driver.request({ request: "runAction", actionId: "memory-add", fields: add });
  const { item } = resultOf(added, "memory-add") as { item: { id: string } };
  const from = driver.events.length;
  const send = (actionId: string, fields = {}) =>
    driver.send({ request: "runAction", actionId, fields });
  const [review, remove] = [send("review"), send("memory-delete", { id: item.id })];
  const asked = (id: number) => driver.next("prompt", (event) => event.requestId === id, from);
  const [name, confirm] = [(await asked(review)).prompt, (await asked(remove)).prompt];
  expect(name.promptId).not.toBe(confirm.promptId);
  const answer = (promptId: number, value: string | boolean) =>
    driver.request({ request: "answerPrompt", promptId, answer: { ok: true, value } });
  await answer(confirm.promptId, true);
  await driver.next("done", (event) => event.requestId === remove, from);
  await answer(name.promptId, "Synthetic Assessor");
  await driver.next("review", () => true, from);
  await driver.request({ request: "review.close" });
  await driver.next("done", (event) => event.requestId === review, from);
});

describe("what may run beside what", () => {
  test("only actions known to be safe beside others are; the rest run alone", () => {
    const lanes = Map.groupBy(TUI_ACTIONS, (action) => action.lane ?? "alone");
    const ids = (lane: "background" | "alone") =>
      lanes
        .get(lane)
        ?.map(({ id }) => id)
        .sort();
    expect(ids("background")).toEqual(["gaps", "index-rebuild", "ingest", "map"]);
    expect(ids("alone")).toEqual([
      "audit-export",
      "audit-verify",
      "destroy",
      "export",
      "model-forget-key",
      "models",
      "rules-set",
      "scope-set",
      "seal",
      "settings",
      "setup",
      "update",
    ]);
    // A long job without Stop would hold the engagement open.
    expect(lanes.get("background")?.every((action) => action.cancellable === true)).toBe(true);
  });

  test("a conflict is the same whichever job came first", () => {
    const jobs = Object.values(GUI_REQUEST_JOBS).filter((job) => job !== null);
    jobs.push({ lane: "background", turn: "map" }, { lane: "background", turn: "ingest" });
    for (const a of jobs) {
      for (const b of jobs) {
        expect(jobsConflict(a, b)).toBe(jobsConflict(b, a));
        if (a.lane === "alone") expect(jobsConflict(a, b)).toBe(true);
      }
    }
    expect(jobsConflict({ lane: "beside", turn: "ask" }, { lane: "beside", turn: "ask" })).toBe(
      true,
    );
    expect(jobsConflict({ lane: "beside" }, { lane: "beside" })).toBe(false);
  });

  test("a secret sent with one request is never given to another", async () => {
    const jobs = createJobs(
      () => undefined,
      (store) => workRunner(store, () => 0),
    );
    const [first, second] = [1, 2].map((id) => jobs.view(id, { lane: "beside" }));
    if (first === undefined || second === undefined) throw new Error("no views");
    for (const job of [first, second]) jobs.start(job);
    first.prompter.hold("passphrase", "synthetic passphrase");
    const asked = second.prompter.password({ message: SECRET_PROMPTS.passphrase });
    expect(second.store.get().dialog).not.toBeNull();
    jobs.cancelDialogs();
    expect((await asked).ok).toBe(false);
    jobs.end(first);
    const after = first.prompter.password({ message: SECRET_PROMPTS.passphrase });
    first.store.cancelDialogs();
    expect((await after).ok).toBe(false);
  });
});

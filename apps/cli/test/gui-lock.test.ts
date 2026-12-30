import { afterEach, beforeEach, describe, expect, setDefaultTimeout, test } from "bun:test";
import { rm } from "node:fs/promises";
import { type MockModelServer, mockModelServer, syntheticModel } from "@aa/llm/testing";
import { tempDataRoot } from "@aa/store/testing";
import { auditTrail } from "./engagement-support.ts";
import {
  createAndUnlock,
  errorsOf,
  type GuiDriver,
  guiWorld,
  heldRun,
  manualTimer,
  openReview,
  resultOf,
  startGui,
} from "./gui-support.ts";
import { evidencePack } from "./ingest-support.ts";
import { PACK } from "./rules-support.ts";

/** A lock, an idle lock and a shutdown always end with the engagement locked (#302). */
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

/** The engine with a new engagement open, and an idle lock the test fires. */
async function unlocked() {
  const clock = manualTimer();
  const { deps, world } = guiWorld(dataRoot, { timer: clock.timer });
  const driver = startGui(deps, dataRoot);
  gui = driver;
  const id = await createAndUnlock(driver, server.baseUrl);
  const start = (actionId: string, fields = {}) =>
    driver.send({ request: "runAction", actionId, fields });
  const answer = (promptId: number, value: string) =>
    driver.send({ request: "answerPrompt", promptId, answer: { ok: true, value } });
  return { driver, world, id, start, answer, fire: clock.fire, rearmed: clock.count };
}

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

test("Lock ends a menu that asks again after each cancel", async () => {
  const { driver, start, answer } = await unlocked();
  const settings = start("settings");
  const menu = await driver.next("prompt", (event) => event.requestId === settings);
  answer(menu.prompt.promptId, "rules-set");
  await driver.next("prompt", (event) => event.prompt.kind === "form");
  driver.send({ request: "lock" });
  await driver.next("locked", (event) => event.reason === "user");
});

test("Lock ends the guided setup, which takes a cancel as a step back", async () => {
  const { driver, start } = await unlocked();
  const setup = start("setup");
  await driver.next("prompt", (event) => event.requestId === setup);
  driver.send({ request: "lock" });
  await driver.next("locked", (event) => event.reason === "user");
});

test("Lock with nothing open leaves the question on screen", async () => {
  const { deps } = guiWorld(dataRoot);
  const driver = startGui(deps, dataRoot);
  gui = driver;
  const setup = driver.send({ request: "runAction", actionId: "setup", fields: {} });
  const { prompt } = await driver.next("prompt", (event) => event.requestId === setup);
  await driver.request({ request: "lock" });
  expect(driver.events.some((event) => event.event === "promptClosed")).toBe(false);
  const answer = { ok: true, value: "leave" } as const;
  await driver.request({ request: "answerPrompt", promptId: prompt.promptId, answer });
  await driver.next("done", (event) => event.requestId === setup);
});

describe("the idle lock", () => {
  test("closes the review and a question nobody answered, and locks", async () => {
    const { driver, start, fire } = await unlocked();
    const add = { text: "A synthetic note", kind: "note", controls: "" };
    const added = await driver.request({
      request: "runAction",
      actionId: "memory-add",
      fields: add,
    });
    const { item } = resultOf(added, "memory-add") as { item: { id: string } };
    await openReview(driver);
    const remove = start("memory-delete", { id: item.id });
    await driver.next("prompt", (event) => event.requestId === remove);
    fire();
    await driver.next("locked", (event) => event.reason === "idle");
  });

  test("leaves an answer that took longer than the idle time on screen for another wait", async () => {
    const { driver, fire } = await unlocked();
    const path = await evidencePack(PACK);
    await driver.request({ request: "runAction", actionId: "ingest", fields: { path } });
    const fields = { question: "Who reviews access?" };
    const asked = await heldRun(driver, server, "ask", { fields, reply: syntheticModel(true) });
    fire();
    asked.release();
    await asked.ended;
    expect((await driver.request({ request: "evidence.list" })).map((e) => e.event)).toContain(
      "evidence",
    );
    expect(driver.events.some((event) => event.event === "locked")).toBe(false);
    fire();
    await driver.next("locked", (event) => event.reason === "idle");
  });

  test("closes a review left open, though a question is still being answered", async () => {
    const { driver, fire } = await unlocked();
    const path = await evidencePack(PACK);
    await driver.request({ request: "runAction", actionId: "ingest", fields: { path } });
    const fields = { question: "Who reviews access?" };
    const asked = await heldRun(driver, server, "ask", { fields, reply: syntheticModel(true) });
    await openReview(driver);
    fire();
    await driver.next("reviewClosed");
    asked.release();
    await driver.next("locked", (event) => event.reason === "idle");
  });

  test("is not put off by a background job that ends", async () => {
    const { driver, start, rearmed } = await unlocked();
    await openReview(driver);
    const before = rearmed();
    const rebuild = start("index-rebuild");
    await driver.next("done", (event) => event.requestId === rebuild);
    // It ran: a request that is refused starts no work.
    const started = driver.events.filter(({ event }) => event === "work");
    expect(started).toContainEqual(expect.objectContaining({ requestId: rebuild }));
    expect(rearmed()).toBe(before);
  });

  test("takes no new work from the moment it fires over a review", async () => {
    const { driver, world, id, start, fire } = await unlocked();
    await openReview(driver);
    const from = driver.events.length;
    fire();
    const late = start("memory-add", { text: "Too late", kind: "note", controls: "" });
    await driver.next("done", (event) => event.requestId === late, from);
    expect(errorsOf(driver.events.slice(from)).map((error) => error.requestId)).toEqual([late]);
    await driver.next("locked", (event) => event.reason === "idle");
    await driver.close();
    gui = undefined;
    const trail = await auditTrail(world, id);
    const locks = trail.filter((entry) => entry.action === "engagement.locked");
    // One lock for the session, not one by the review and another by the app.
    expect(locks.filter((entry) => JSON.stringify(entry.payload).includes("idle"))).toHaveLength(1);
  });
});

describe("while an engagement unlocks", () => {
  /** An engagement locked again, and its unlock sent with `then` right behind it. */
  async function unlockThen(then: (driver: GuiDriver) => void) {
    const { driver, world, id } = await unlocked();
    await driver.request({ request: "lock" });
    await driver.next("locked");
    const from = driver.events.length;
    driver.send({ request: "unlock", engagementId: id, method: "keychain" });
    then(driver);
    return { driver, world, id, from };
  }

  test("a lock comes after it and locks what it opened", async () => {
    const { driver, from } = await unlockThen((gui) => gui.send({ request: "lock" }));
    await driver.next("unlocked", () => true, from);
    await driver.next("locked", (event) => event.reason === "user", from);
  });

  test("a shutdown locks what it opened before the engine ends", async () => {
    const { driver, world, id } = await unlockThen((gui) => gui.send({ request: "shutdown" }));
    // The app closes the channel once it has asked for the shutdown.
    await driver.close();
    gui = undefined;
    const trail = (await auditTrail(world, id)).slice(-3);
    // The last entry is the unlock that reads the trail.
    expect(trail.map(({ action, payload }) => [action, payload])).toEqual([
      ["engagement.unlocked", expect.anything()],
      ["engagement.locked", expect.objectContaining({ reason: "exit" })],
      ["engagement.unlocked", expect.anything()],
    ]);
  });
});

test("a conversation cleared while the model answers stays cleared", async () => {
  const { driver } = await unlocked();
  const path = await evidencePack(PACK);
  await driver.request({ request: "runAction", actionId: "ingest", fields: { path } });
  const fields = { question: "Who reviews access?" };
  const asked = await heldRun(driver, server, "ask", { fields, reply: syntheticModel(true) });
  await driver.request({ request: "clearConversation" });
  asked.release();
  await asked.ended;
  const sentSince = server.requests.length;
  server.script(syntheticModel(true));
  await driver.request({ request: "ask", question: "How often is access reviewed?" });
  expect(server.requests.length).toBeGreaterThan(sentSince);
  expect(JSON.stringify(server.requests.slice(sentSince))).not.toContain("Who reviews access?");
});

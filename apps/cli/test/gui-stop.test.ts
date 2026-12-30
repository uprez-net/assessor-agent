import { afterEach, beforeEach, expect, setDefaultTimeout, test } from "bun:test";
import { rm } from "node:fs/promises";
import { join } from "node:path";
import { GapsReport, IndexRebuildReport, IngestReport, MAX_EMBED_TEXTS, MapReport } from "@aa/core";
import {
  embeddings,
  type Handler,
  type MockModelServer,
  mockModelServer,
  syntheticModel,
} from "@aa/llm/testing";
import { tempDataRoot } from "@aa/store/testing";
import { auditTrail } from "./engagement-support.ts";
import { createAndUnlock, type GuiDriver, guiWorld, resultOf, startGui } from "./gui-support.ts";
import { evidencePack } from "./ingest-support.ts";
import { PACK } from "./rules-support.ts";

/** Stop on the long jobs of the desktop app: what is done stays, and the report says what is left (#302). */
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

/** The engine with the synthetic pack ingested, not embedded. */
async function ingested(pack: Record<string, string> = PACK) {
  const { deps, world } = guiWorld(dataRoot);
  const driver = startGui(deps, dataRoot);
  gui = driver;
  const id = await createAndUnlock(driver, server.baseUrl);
  const path = await evidencePack(pack);
  const done = await driver.request({
    request: "runAction",
    actionId: "ingest",
    fields: { path, noEmbed: true },
  });
  const { chunks } = IngestReport.parse(resultOf(done, "ingest"));
  return { driver, world, id, chunks };
}

/** Runs an action, presses Stop once the model holds its last scripted call, and returns the result. */
async function stopped(
  driver: GuiDriver,
  actionId: string,
  before: readonly Handler[],
  fields = {},
) {
  const held = Promise.withResolvers<void>();
  const never = Promise.withResolvers<Response>();
  server.script(...before, () => {
    held.resolve();
    return never.promise;
  });
  const from = driver.events.length;
  const run = driver.send({ request: "runAction", actionId, fields });
  const ended = driver.next("done", (event) => event.requestId === run, from);
  await Promise.race([
    held.promise,
    ended.then(() => Promise.reject(new Error("it ended before Stop was pressed"))),
  ]);
  await driver.request({ request: "cancel" });
  await ended;
  never.resolve(new Response());
  return resultOf(driver.events.slice(from), actionId);
}

test("Stop ends a map at once: the proposals made stay, and the control cut short has none", async () => {
  const { driver, world, id } = await ingested();
  const report = MapReport.parse(await stopped(driver, "map", [syntheticModel(true)]));
  expect(report.proposals.map((proposal) => proposal.status)).toEqual(["proposed"]);
  expect(report.notAssessed).toBeGreaterThan(0);
  expect(report.engineRecord.at(-1)).toMatchObject({ status: "stopped" });
  const progress = driver.events.findLast((event) => event.event === "progress");
  expect(progress).toMatchObject({ done: 1, total: 1 + (report.notAssessed ?? 0) });
  const text = driver.events.findLast((event) => event.event === "output");
  expect(text).toMatchObject({ text: expect.stringContaining("Stopped early") });
  await driver.close();
  gui = undefined;
  const actions = (await auditTrail(world, id)).map((entry) => entry.action);
  expect(actions.filter((action) => action === "agent.proposed")).toHaveLength(1);
  // The cancelled call is audited too, and the rules' own run.
  expect(actions.filter((action) => action === "model.called")).toHaveLength(2);
  expect(actions).toContain("rules.ran");
});

test("Stop ends the model step of a gaps run and keeps the drafted requests", async () => {
  const { driver } = await ingested();
  const out = join(dataRoot, "gaps.md");
  const report = GapsReport.parse(await stopped(driver, "gaps", [], { out }));
  expect(report.proposals).toEqual([]);
  expect(report.notAssessed).toBeGreaterThan(0);
  expect(report.requests.length).toBeGreaterThan(0);
  // The file says so too: its engine record is what shows which steps ran.
  expect(await Bun.file(out).text()).toMatch(/Gap proposals.*stopped/);
});

test("Stop ends an index rebuild, saying how many chunks are left, and a search embeds them", async () => {
  const line = "Synthetic note about the quarterly access review of the imaginary office. ";
  const sections = Array.from({ length: 70 }, (_, n) => `## Part ${n}\n${line.repeat(8)}\n`);
  const { driver, world, id, chunks } = await ingested({ "notes/all.md": sections.join("\n") });
  // The embeddings model is set from the command line while the engagement is locked.
  await driver.close();
  const model = ["--provider", "llama-cpp", "--base-url", server.baseUrl, "--model", "synthetic"];
  const set = await world.run([
    "model",
    "set",
    "--engagement",
    id,
    "--role",
    "embeddings",
    ...model,
  ]);
  expect(set.code).toBe(0);
  const again = startGui(guiWorld(dataRoot, {}, world.keyStore).deps, dataRoot);
  gui = again;
  await again.request({ request: "unlock", engagementId: id, method: "keychain" });

  expect(chunks).toBeGreaterThan(MAX_EMBED_TEXTS);
  // The probe and the first batch are answered; the second batch is held.
  const report = await stopped(again, "index-rebuild", [embeddings(), embeddings()]);
  expect(IndexRebuildReport.parse(report)).toEqual({
    engagementId: id,
    embedded: MAX_EMBED_TEXTS,
    notEmbedded: chunks - MAX_EMBED_TEXTS,
  });
  server.script(embeddings(), embeddings());
  const found = await again.request({
    request: "runAction",
    actionId: "search",
    fields: { query: "synthetic" },
  });
  expect(resultOf(found, "search")).toMatchObject({
    mode: "hybrid",
    embedded: chunks - MAX_EMBED_TEXTS,
  });
});

import { afterEach, beforeEach, describe, expect, setDefaultTimeout, test } from "bun:test";
import { rm, writeFile } from "node:fs/promises";
import { join } from "node:path";
import { fixtureAssets } from "@aa/controls/testing";
import { type GuiEventOf, IngestReport, InitReport, memoryKeyStore } from "@aa/core";
import { type MockModelServer, mockModelServer } from "@aa/llm/testing";
import { tempDataRoot } from "@aa/store/testing";
import type { ProgramDeps } from "#src/program.ts";
import { nonInteractivePrompter } from "#src/prompt/prompter.ts";
import { NAME, PASSPHRASE } from "./engagement-support.ts";
import { type GuiDriver, resultOf, startGui } from "./gui-support.ts";
import { evidencePack } from "./ingest-support.ts";
import { SOURCE } from "./parse-fixtures.ts";
import { runProgram } from "./run-aa.ts";

setDefaultTimeout(60_000);

/** The synthetic evidence pack's ZIP archive (packages/eval/fixtures/pack). */
const ZIP = join(
  import.meta.dir,
  "..",
  "..",
  "..",
  "packages",
  "eval",
  "fixtures",
  "pack",
  "archives",
  "client-upload-2026-10.zip",
);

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

const deps = (): Partial<ProgramDeps> => ({
  assets: fixtureAssets("2000.01", "2000.06"),
  keyStore: memoryKeyStore({ available: true }),
  env: {},
  prompter: nonInteractivePrompter,
  parseCommand: SOURCE,
});

/** A new engagement made through the channel, its id; unlocked with the keychain when asked. */
async function created(driver: GuiDriver, unlock: boolean): Promise<string> {
  const events = await driver.request({
    request: "createEngagement",
    options: {
      name: NAME,
      class: "P",
      ism: "2000.06",
      endpoint: server.baseUrl,
      recovery: false,
    },
    passphrase: PASSPHRASE,
  } as never);
  const report = InitReport.parse(resultOf(events, "init"));
  if (unlock) {
    const unlocked = await driver.request({
      request: "unlock",
      engagementId: report.engagementId,
      method: "keychain",
    });
    expect(unlocked.map((event) => event.event)).toContain("unlocked");
  }
  return report.engagementId;
}

describe("evidence by path in the desktop app (#257)", () => {
  test("evidence.check says what each path is, with no engagement open, opening nothing", async () => {
    const root = await evidencePack({ "policy.md": "# Synthetic policy\n" });
    const odd = join(root, "notes.ZIP");
    await writeFile(odd, "not really a zip");
    gui = startGui(deps(), dataRoot);
    const missing = join(root, "not-there.pdf");
    const events = await gui.request({
      request: "evidence.check",
      paths: [root, ZIP, join(root, "policy.md"), odd, missing],
    });
    const checks = events.find(
      (event): event is GuiEventOf<"evidenceChecks"> => event.event === "evidenceChecks",
    );
    expect(checks?.items).toEqual([
      { path: root, kind: "folder" },
      { path: ZIP, kind: "zip" },
      { path: join(root, "policy.md"), kind: "file" },
      { path: odd, kind: "zip" },
      { path: missing, kind: "missing" },
    ]);
    expect(events.some((event) => event.event === "error")).toBe(false);
  });

  test("a ZIP from the synthetic pack ingested in the app equals aa ingest --json", async () => {
    const shared = deps();
    gui = startGui(shared, dataRoot);
    const viaApp = await created(gui, true);
    const ran = await gui.request({
      request: "runAction",
      actionId: "ingest",
      fields: { path: ZIP },
    });
    const fromApp = IngestReport.parse(resultOf(ran, "ingest"));
    expect(String(fromApp.engagementId)).toBe(viaApp);
    expect(fromApp.stored).toBeGreaterThan(0);
    await gui.request({ request: "lock" });
    const viaCli = await created(gui, false);
    await gui.close();
    gui = undefined;
    const cli = await runProgram(shared, [
      "ingest",
      ZIP,
      "--engagement",
      viaCli,
      "--json",
      "--data-dir",
      dataRoot,
    ]);
    expect(cli.code).toBe(0);
    const fromCli = IngestReport.parse(JSON.parse(cli.stdout));
    expect({ ...fromApp, engagementId: viaCli }).toEqual(fromCli);
  });
});

import { afterEach, beforeEach, describe, expect, setDefaultTimeout, test } from "bun:test";
import { rm } from "node:fs/promises";
import { fixtureAssets } from "@aa/controls/testing";
import {
  type EngagementId,
  type GuiEvent,
  type GuiEventOf,
  IngestReport,
  InitReport,
  MapReport,
  memoryKeyStore,
  type TimerPort,
} from "@aa/core";
import { type MockModelServer, mockModelServer } from "@aa/llm/testing";
import { tempDataRoot } from "@aa/store/testing";
import type { ProgramDeps } from "#src/program.ts";
import { nonInteractivePrompter } from "#src/prompt/prompter.ts";
import { syntheticModel } from "./agent-support.ts";
import { auditTrail, NAME, PASSPHRASE, type World } from "./engagement-support.ts";
import { type GuiDriver, resultOf, startGui } from "./gui-support.ts";
import { evidencePack } from "./ingest-support.ts";
import { SOURCE } from "./parse-fixtures.ts";
import { PACK } from "./rules-support.ts";
import { runProgram } from "./run-aa.ts";

setDefaultTimeout(60_000);

/** A timer the test fires by hand. */
function manualTimer() {
  const armed = new Set<() => void>();
  const timer: TimerPort = {
    after: (_ms, run) => {
      armed.add(run);
      return () => void armed.delete(run);
    },
  };
  const fire = () => {
    for (const run of [...armed]) {
      armed.delete(run);
      run();
    }
  };
  return { timer, fire };
}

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

/** A world for the sidecar: no passphrase file, so every secret comes through the channel. */
function guiWorld(options: { keychain?: boolean; timer?: TimerPort } = {}) {
  const keyStore = memoryKeyStore({ available: options.keychain ?? true });
  const deps: Partial<ProgramDeps> = {
    assets: fixtureAssets("2000.01", "2000.06"),
    keyStore,
    env: {},
    prompter: nonInteractivePrompter,
    parseCommand: SOURCE,
    ...(options.timer !== undefined && { timer: options.timer }),
  };
  const world: World = {
    dataRoot,
    keyStore,
    env: {},
    run: (args, overrides = {}) =>
      runProgram({ ...deps, ...overrides }, [...args, "--data-dir", dataRoot]),
    init: async () => {
      throw new Error("not used");
    },
  };
  return { deps, world };
}

const initOptions = (extra: Record<string, unknown> = {}) => ({
  name: NAME,
  class: "P",
  ism: "2000.06",
  endpoint: server.baseUrl,
  recovery: true,
  ...extra,
});

/** Creates the synthetic engagement through the channel and unlocks it with the keychain. */
async function createAndUnlock(driver: GuiDriver): Promise<EngagementId> {
  const created = await driver.request({
    request: "createEngagement",
    options: initOptions(),
    passphrase: PASSPHRASE,
  } as never);
  const report = InitReport.parse(resultOf(created, "init"));
  expect(report.recoveryCode).not.toBeNull();
  const unlocked = await driver.request({
    request: "unlock",
    engagementId: report.engagementId,
    method: "keychain",
  });
  expect(unlocked.map((event) => event.event)).toContain("unlocked");
  return report.engagementId;
}

/** Answers every prompt the request asks with its first choice or initial value, until it ends. */
async function answerUntilDone(driver: GuiDriver, id: number, from: number): Promise<void> {
  const answered = new Set<number>();
  for (;;) {
    const events = driver.events.slice(from);
    if (events.some((event) => event.event === "done" && event.requestId === id)) return;
    const open = events.findLast(
      (event): event is GuiEventOf<"prompt"> => event.event === "prompt",
    );
    const closed = events.some(
      (event) => event.event === "promptClosed" && event.promptId === open?.prompt.promptId,
    );
    if (open !== undefined && !closed && !answered.has(open.prompt.promptId)) {
      answered.add(open.prompt.promptId);
      const { prompt } = open;
      const value =
        prompt.kind === "confirm"
          ? false
          : (prompt.choices?.[0]?.value ??
            (typeof prompt.initial === "string" ? prompt.initial : "synthetic-model"));
      driver.send({
        request: "answerPrompt",
        promptId: prompt.promptId,
        answer: { ok: true, value },
      });
    }
    await Bun.sleep(5);
  }
}

const errorsOf = (events: readonly GuiEvent[]) =>
  events.filter((event): event is GuiEventOf<"error"> => event.event === "error");

describe("aa __gui", () => {
  test("drives a whole session: new engagement, unlock, ingest, evidence list, map, review, lock", async () => {
    const { deps, world } = guiWorld();
    gui = startGui(deps, dataRoot);
    const ready = await gui.next("ready");
    expect(ready.dataRoot).toBe(dataRoot);
    const id = await createAndUnlock(gui);
    const header = await gui.next("header", (event) => event.engagement !== null);
    expect(header.engagement).toMatchObject({ id, name: NAME, classification: "P" });

    const root = await evidencePack(PACK);
    const ingested = await gui.request({
      request: "runAction",
      actionId: "ingest",
      fields: { path: root },
    });
    const ingest = IngestReport.parse(resultOf(ingested, "ingest"));
    expect(ingest.stored).toBe(2);
    expect(ingested.map((event) => event.event)).toEqual(
      expect.arrayContaining(["work", "stage", "workEnded"]),
    );

    const listed = await gui.request({ request: "evidence.list" });
    const library = listed.find(
      (event): event is GuiEventOf<"evidence"> => event.event === "evidence",
    );
    expect(library?.items.map((item) => item.name).sort()).toEqual([
      "evidence/policies/access.md",
      "evidence/registers/annex.csv",
    ]);
    expect(library?.items.every((item) => item.chunks > 0)).toBe(true);
    const first = library?.items[0];
    if (first === undefined) throw new Error("no evidence listed");
    const detail = await gui.request({ request: "evidence.detail", fileId: first.id });
    expect(detail.some((event) => event.event === "evidenceDetail")).toBe(true);

    server.script(syntheticModel(true));
    const mapped = await gui.request({
      request: "runAction",
      actionId: "map",
      fields: { controls: "ISM-9001" },
    });
    const map = MapReport.parse(resultOf(mapped, "map"));
    expect(map.proposals.map((proposal) => proposal.ismId)).toEqual(["ISM-9001"]);

    const from = gui.events.length;
    const reviewId = gui.send({ request: "runAction", actionId: "review", fields: {} });
    const named = await gui.next(
      "prompt",
      (event) => event.prompt.title.startsWith("Your name"),
      from,
    );
    await gui.request({
      request: "answerPrompt",
      promptId: named.prompt.promptId,
      answer: { ok: true, value: "Synthetic Assessor" },
    });
    const queue = await gui.next("review", () => true, from);
    expect(queue.items.length).toBeGreaterThan(0);
    // A second piece of work is refused while the review screen is open.
    const second = await gui.request({ request: "runAction", actionId: "model-list", fields: {} });
    expect(errorsOf(second).map((event) => event.code)).toEqual(["USER_CONFLICT"]);
    const proposal = map.proposals[0];
    const decided = await gui.request({
      request: "review.decide",
      decision: { ismId: "ISM-9001", proposalId: proposal?.id, action: "accept" },
    } as never);
    expect(resultOf(decided, "review-decide")).toMatchObject({
      ismId: "ISM-9001",
      action: "accept",
    });
    // The decision comes back on its own request's reply, so the app can match it.
    expect(decided.find((event) => event.event === "result")?.requestId).toBeNumber();
    await gui.request({ request: "review.close" });
    await gui.next("done", (event) => event.requestId === reviewId, from);

    await gui.request({ request: "lock" });
    await gui.next("locked", (event) => event.reason === "user");
    await gui.close();
    gui = undefined;

    const actions = (await auditTrail(world, id)).map((entry) => entry.action);
    expect(actions).toEqual(
      expect.arrayContaining([
        "engagement.created",
        "engagement.unlocked",
        "decision.recorded",
        "engagement.locked",
      ]),
    );
  });

  test("results equal the CLI's --json for the same engagement", async () => {
    const { deps } = guiWorld();
    gui = startGui(deps, dataRoot);
    const id = await createAndUnlock(gui);
    const at = ["--data-dir", dataRoot];
    const commands = [
      ["controls-list", { class: "P", ism: "" }, ["controls", "list", "--class", "P", "--json"]],
      ["model-defaults", {}, ["model", "defaults", "--json"]],
      ["scope-list", {}, ["controls", "scope", "list", "--engagement", id, "--json", ...at]],
      ["rules-show", {}, ["rules", "show", "--engagement", id, "--json", ...at]],
    ] as const;
    const fromGui: unknown[] = [];
    for (const [actionId, fields] of commands) {
      fromGui.push(
        resultOf(await gui.request({ request: "runAction", actionId, fields }), actionId),
      );
    }
    await gui.close();
    gui = undefined;
    for (const [index, [, , argv]] of commands.entries()) {
      const cli = await runProgram(deps, [...argv]);
      expect(cli.code).toBe(0);
      expect(fromGui[index]).toEqual(JSON.parse(cli.stdout));
    }
  });

  test("a prompt's answer of the wrong kind is asked again; Cancel leaves the memory item", async () => {
    const { deps } = guiWorld();
    gui = startGui(deps, dataRoot);
    await createAndUnlock(gui);
    const added = await gui.request({
      request: "runAction",
      actionId: "memory-add",
      fields: { text: "A synthetic note", kind: "note", controls: "" },
    });
    const item = resultOf(added, "memory-add") as { item: { id: string } };
    const from = gui.events.length;
    const run = gui.send({
      request: "runAction",
      actionId: "memory-delete",
      fields: { id: item.item.id },
    });
    const asked = await gui.next("prompt", (event) => event.prompt.kind === "confirm", from);
    await gui.request({
      request: "answerPrompt",
      promptId: asked.prompt.promptId,
      answer: { ok: true, value: "yes" },
    });
    const again = await gui.next("prompt", (event) => event.prompt.error !== undefined, from);
    expect(again.prompt.promptId).toBe(asked.prompt.promptId);
    await gui.request({
      request: "answerPrompt",
      promptId: asked.prompt.promptId,
      answer: { ok: false },
    });
    await gui.next("done", (event) => event.requestId === run, from);
    const listed = await gui.request({
      request: "runAction",
      actionId: "memory-list",
      fields: { kind: "", controls: "" },
    });
    expect(JSON.stringify(resultOf(listed, "memory-list"))).toContain(item.item.id);
  });

  test("the idle lock fires through the channel and is audited as idle", async () => {
    const clock = manualTimer();
    const { deps, world } = guiWorld({ timer: clock.timer });
    gui = startGui(deps, dataRoot);
    const id = await createAndUnlock(gui);
    const tick = await gui.next("idleTick");
    expect(tick.secondsLeft).toBe(15 * 60);
    await gui.request({ request: "setIdleMinutes", minutes: 1 });
    clock.fire();
    await gui.next("locked", (event) => event.reason === "idle");
    await gui.close();
    gui = undefined;
    const locks = (await auditTrail(world, id)).filter(
      (entry) => entry.action === "engagement.locked",
    );
    expect(locks.map((entry) => entry.payload)).toContainEqual(
      expect.objectContaining({ reason: "idle" }),
    );
  });

  test("closing stdin locks the engagement (reason exit) and ends the sidecar", async () => {
    const { deps, world } = guiWorld();
    gui = startGui(deps, dataRoot);
    const id = await createAndUnlock(gui);
    await gui.close();
    expect(gui.events.at(-1)).toMatchObject({ event: "header", engagement: null });
    gui = undefined;
    const locks = (await auditTrail(world, id)).filter(
      (entry) => entry.action === "engagement.locked",
    );
    expect(locks.at(-1)?.payload).toMatchObject({ reason: "exit" });
  });

  test("a hosted provider is refused for a PROTECTED engagement with exit code 2", async () => {
    const { deps } = guiWorld();
    gui = startGui(deps, dataRoot);
    const from = gui.events.length;
    const id = gui.send({
      request: "createEngagement",
      options: initOptions({
        provider: "gemini",
        model: "gemini-2.5-flash",
        keyEnv: "GEMINI_API_KEY",
        allowHosted: true,
      }),
      passphrase: PASSPHRASE,
    } as never);
    // The wizard asks about the embeddings model; the app answers each question it asks.
    await answerUntilDone(gui, id, from);
    const refusals = errorsOf(gui.events.slice(from)).filter((event) => event.requestId === id);
    expect(refusals.map((event) => event.exitCode)).toContain(2);
  });

  test("passphrases never appear in an event; a wrong one is refused and can be retried", async () => {
    const { deps } = guiWorld({ keychain: false });
    gui = startGui(deps, dataRoot);
    const created = await gui.request({
      request: "createEngagement",
      options: initOptions(),
      passphrase: PASSPHRASE,
    } as never);
    const { engagementId } = InitReport.parse(resultOf(created, "init"));
    const wrong = await gui.request({
      request: "unlock",
      engagementId,
      method: "passphrase",
      secret: "a wrong synthetic passphrase",
    });
    expect(errorsOf(wrong)).toHaveLength(1);
    const right = await gui.request({
      request: "unlock",
      engagementId,
      method: "passphrase",
      secret: PASSPHRASE,
    });
    expect(right.some((event) => event.event === "unlocked")).toBe(true);
    const text = gui.lines.join("\n");
    expect(text).not.toContain(PASSPHRASE);
    expect(text).not.toContain("a wrong synthetic passphrase");
  });

  test("destroy needs the name or id typed back, then erases the engagement", async () => {
    const { deps } = guiWorld();
    gui = startGui(deps, dataRoot);
    const id = await createAndUnlock(gui);
    const refused = await gui.request({
      request: "destroyEngagement",
      engagementId: id,
      typed: "not the name",
      recovery: false,
      secret: PASSPHRASE,
    });
    expect(errorsOf(refused).map((event) => event.code)).toEqual(["USER_INVALID_ARGUMENT"]);
    const destroyed = await gui.request({
      request: "destroyEngagement",
      engagementId: id,
      typed: NAME,
      recovery: false,
      secret: PASSPHRASE,
    });
    expect(destroyed.some((event) => event.event === "locked")).toBe(true);
    expect(resultOf(destroyed, "destroy")).toMatchObject({ record: { engagementId: id } });
    const listed = await gui.request({ request: "listEngagements" });
    expect(listed.find((event) => event.event === "engagements")).toMatchObject({ items: [] });
  });
});

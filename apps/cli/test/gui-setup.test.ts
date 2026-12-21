import { afterEach, beforeEach, describe, expect, setDefaultTimeout, test } from "bun:test";
import { rm } from "node:fs/promises";
import { fixtureAssets } from "@aa/controls/testing";
import {
  type GuiEventOf,
  memoryKeyStore,
  PINNED_PROVIDERS,
  SETUP_DONE_TITLE,
  SETUP_MOVES,
} from "@aa/core";
import { type MockModelServer, mockModelServer } from "@aa/llm/testing";
import { tempDataRoot } from "@aa/store/testing";
import type { ProgramDeps } from "#src/program.ts";
import { nonInteractivePrompter } from "#src/prompt/prompter.ts";
import { type GuiDriver, startGui } from "./gui-support.ts";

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

const deps = (): Partial<ProgramDeps> => ({
  assets: fixtureAssets("2000.01", "2000.06"),
  keyStore: memoryKeyStore({ available: true }),
  env: {},
  prompter: nonInteractivePrompter,
});

type Prompt = GuiEventOf<"prompt">["prompt"];

/** Runs the desktop app's setup to its end, answering each question with `answer`. */
async function runSetup(driver: GuiDriver, answer: (prompt: Prompt) => string) {
  const from = driver.events.length;
  const id = driver.send({ request: "runAction", actionId: "setup", fields: { from: "" } });
  const asked: Prompt[] = [];
  for (;;) {
    const events = driver.events.slice(from);
    if (events.some((event) => event.event === "done" && event.requestId === id)) break;
    const open = events.findLast(
      (event): event is GuiEventOf<"prompt"> => event.event === "prompt",
    );
    const closed = events.some(
      (event) => event.event === "promptClosed" && event.promptId === open?.prompt.promptId,
    );
    if (open !== undefined && !closed && !asked.some((p) => p.promptId === open.prompt.promptId)) {
      asked.push(open.prompt);
      driver.send({
        request: "answerPrompt",
        promptId: open.prompt.promptId,
        answer: { ok: true, value: answer(open.prompt) },
      });
    }
    await Bun.sleep(5);
  }
  const outputs = driver.events
    .slice(from)
    .filter((event): event is GuiEventOf<"output"> => event.event === "output");
  return { asked, outputs };
}

/**
 * The servers setup said it was asking, in the order asked. Setup names a server in its work's
 * stage just before it connects, so this catches a connection to any host, not only to the mock
 * server, without wrapping fetch (allowed only in packages/llm).
 */
const askedServers = (driver: GuiDriver): string[] =>
  driver.events
    .filter((event): event is GuiEventOf<"stage"> => event.event === "stage")
    .map((event) => event.label)
    .filter((label) => label.startsWith("Asking ") && label.endsWith(" which models it offers"));

const moveOn = (prompt: Prompt): string | undefined =>
  prompt.choices?.some((choice) => choice.value === SETUP_MOVES.continue)
    ? SETUP_MOVES.continue
    : undefined;

describe("setup in the desktop app (#260)", () => {
  test("a hosted provider is offered, asks for no address and is never contacted", async () => {
    gui = startGui(deps(), dataRoot);
    const { asked, outputs } = await runSetup(gui, (prompt) => {
      if (prompt.title === "Model server") return "gemini";
      return moveOn(prompt) ?? "";
    });
    const providers = asked.find((prompt) => prompt.title === "Model server");
    const offered = providers?.choices?.map((choice) => choice.value) ?? [];
    for (const hosted of PINNED_PROVIDERS) expect(offered).toContain(hosted);
    expect(asked.map((prompt) => prompt.title)).not.toContain("Base URL of the server");
    const found = outputs.find((output) => output.title === "Model server");
    expect(found?.tone).toBe("info");
    expect(found?.text).toContain("not contacted");
    expect(server.requests).toHaveLength(0);
    expect(askedServers(gui)).toEqual([]);
    expect(asked.at(-1)?.title).toBe(SETUP_DONE_TITLE);
  });

  test("a local server is asked for its address and checked; each check has a tone", async () => {
    server.script(() => Response.json({ data: [{ id: "qwen3-8b" }, { id: "qwen3-embedding" }] }));
    gui = startGui(deps(), dataRoot);
    const { asked, outputs } = await runSetup(gui, (prompt) => {
      if (prompt.title === "Model server") return "llama-cpp";
      if (prompt.title === "Base URL of the server") return server.baseUrl;
      return moveOn(prompt) ?? prompt.choices?.[0]?.value ?? "";
    });
    expect(asked.map((prompt) => prompt.title)).toContain("Base URL of the server");
    // The same probe sees a server that is contacted, so its empty answer above means something.
    const host = new URL(server.baseUrl).host;
    expect(askedServers(gui)).toContain(`Asking ${host} which models it offers`);
    const tones = new Map(outputs.map((output) => [output.title, output.tone]));
    expect(tones.get("Model server")).toBe("success");
    expect(tones.get("OS keychain")).toBe("success");
    expect(["success", "warning", "error"]).toContain(tones.get("Check the installation") ?? "");
  });
});

import { afterEach, beforeEach, expect, setDefaultTimeout, test } from "bun:test";
import { rm } from "node:fs/promises";
import type { GuiEventOf, GuiPrompt, GuiPromptAnswer } from "@aa/core";
import { type MockModelServer, mockModelServer } from "@aa/llm/testing";
import { tempDataRoot } from "@aa/store/testing";
import { fakeGithub, GITHUB_KEY, REPOSITORY } from "./connector-support.ts";
import {
  createAndUnlock,
  errorsOf,
  type GuiDriver,
  guiWorld,
  resultOf,
  startGui,
} from "./gui-support.ts";

setDefaultTimeout(60_000);

let dataRoot = "";
let server: MockModelServer;
let gui: GuiDriver | undefined;
beforeEach(async () => {
  dataRoot = await tempDataRoot();
  server = mockModelServer();
});
afterEach(async () => {
  await gui?.close();
  gui = undefined;
  server.stop();
  await rm(dataRoot, { recursive: true, force: true });
});

/** What the assessor answers each question of a first import, by the start of its title. */
const ANSWERS: readonly (readonly [string, GuiPromptAnswer])[] = [
  ["Connect this engagement to GitHub", { ok: true, value: true }],
  ["Are this computer and the network", { ok: true, value: true }],
  ["Where is the GitHub key", { ok: true, value: "keychain" }],
  ["GitHub key", { ok: true, value: GITHUB_KEY }],
  ["Which repository", { ok: true, value: REPOSITORY }],
  ["Documents in", { ok: true, value: { folder0: true, otherPaths: "" } }],
];

test("an import runs through the desktop app's dialogs, and never echoes the key", async () => {
  const fake = fakeGithub({ "SECURITY.md": "# Security\nReport issues to the synthetic team." });
  const driver = startGui({ ...guiWorld(dataRoot).deps, github: fake.github }, dataRoot);
  gui = driver;
  await createAndUnlock(driver, server.baseUrl);
  const from = driver.events.length;
  const fields = { provider: "github" };
  const id = driver.send({ request: "runAction", actionId: "import", fields });
  const asked: GuiPrompt[] = [];
  for (const [title, answer] of ANSWERS) {
    const { prompt }: GuiEventOf<"prompt"> = await driver.next(
      "prompt",
      (event) => event.prompt.title.startsWith(title),
      from,
    );
    asked.push(prompt);
    await driver.request({ request: "answerPrompt", promptId: prompt.promptId, answer });
  }
  await driver.next("done", (event) => event.requestId === id, from);
  const seen = driver.events.slice(from);
  expect(errorsOf(seen)).toEqual([]);
  expect(asked.map(({ kind }) => kind)).toEqual([
    "confirm",
    "confirm",
    "select",
    "password",
    "select",
    "form",
  ]);
  expect(resultOf(seen, "import")).toMatchObject({
    collection: { connector: "github", complete: true, stored: 1 },
    ingest: { stored: 1 },
  });
  expect(driver.lines.join("\n")).not.toContain(GITHUB_KEY);
  const listed = await driver.request({ request: "evidence.list" });
  const library = listed.find((event) => event.event === "evidence");
  const names = library?.event === "evidence" ? library.items.map(({ name }) => name) : [];
  expect(names[0]).toBe(`github.com/${REPOSITORY}/SECURITY.md`);
  expect(names).toHaveLength(2);
});

import { afterEach, describe, expect, test } from "bun:test";
import { type Instance, render } from "ink";
import { Shell } from "#src/shell/Shell.tsx";
import { createShellStore, type ShellStore } from "#src/shell/store.ts";
import type { ActionSpec, FieldValues, ShellController } from "#src/shell/types.ts";
import { type FakeTerminal, fakeTerminal, KEYS } from "../terminal.ts";

const ACTIONS: readonly ActionSpec[] = [
  {
    id: "search",
    title: "Search the evidence",
    group: "Evidence",
    slash: "search",
    restField: "query",
    fields: [{ kind: "text", name: "query", label: "Query", required: true }],
  },
  {
    id: "models",
    title: "Choose the chat or embeddings model",
    group: "Models",
    slash: "model",
    shortcut: "Ctrl-O",
    fields: [],
  },
  {
    id: "settings",
    title: "Settings",
    group: "App",
    slash: "settings",
    shortcut: "Ctrl-S",
    fields: [],
  },
];

interface Calls {
  submit: string[];
  invoke: [string, FieldValues][];
  answers: unknown[];
  cancel: number;
  quit: number;
}

let app: Instance | undefined;
afterEach(() => {
  app?.unmount();
  app = undefined;
});

async function shown(): Promise<{ terminal: FakeTerminal; store: ShellStore; calls: Calls }> {
  const terminal = fakeTerminal(100, 24);
  const store = createShellStore({
    header: { title: "Demo", segments: [{ label: "chat", value: "qwen (ollama)" }] },
    actions: ACTIONS,
    placeholder: "Ask about the evidence, or type / for commands",
    lockAt: 15 * 60_000,
  });
  const calls: Calls = { submit: [], invoke: [], answers: [], cancel: 0, quit: 0 };
  const controller: ShellController = {
    submit: (text) => void calls.submit.push(text),
    invoke: (id, values) => void calls.invoke.push([id, values]),
    answer: (id, answer) => {
      calls.answers.push(answer);
      store.answer(id, answer);
    },
    cancel: () => void calls.cancel++,
    activity: () => undefined,
    quit: () => void calls.quit++,
    closeView: () => undefined,
  };
  app = render(<Shell store={store} controller={controller} color={false} now={() => 0} />, {
    stdin: terminal.stdin,
    stdout: terminal.stdout,
    debug: true,
    interactive: true,
    patchConsole: false,
    exitOnCtrlC: false,
  });
  await Bun.sleep(20);
  return { terminal, store, calls };
}

const typeEach = async (terminal: FakeTerminal, text: string) => {
  for (const char of text) await terminal.type(char);
};

describe("the interactive app's screen", () => {
  test("draws the header, the input box, the key line and the lock countdown", async () => {
    const { terminal } = await shown();
    const frame = terminal.lastFrame();
    expect(frame).toContain("Demo");
    expect(frame).toContain("chat qwen (ollama)");
    expect(frame).toContain("Ask about the evidence, or type / for commands");
    expect(frame).toContain("^O model");
    expect(frame).toContain("locks in 15m");
  });

  test("aa setup's step shows in the header and its choices answer with Enter (P13-T2)", async () => {
    const { terminal, store } = await shown();
    store.set({
      header: { title: "Setup", segments: [{ label: "step", value: "2 of 6 · Model server" }] },
    });
    const answer = store.ask({
      kind: "select",
      title: "Model server checked",
      choices: [
        { value: "continue", label: "Continue" },
        { value: "again", label: "Check again" },
        { value: "back", label: "Back" },
      ],
      initial: "continue",
    });
    await terminal.type(KEYS.down);
    const frame = terminal.lastFrame();
    expect(frame).toContain("Setup");
    expect(frame).toContain("step 2 of 6 · Model server");
    expect(frame).toContain("Check again");
    await terminal.type(KEYS.enter);
    expect(await answer).toEqual({ ok: true, value: "again" });
  });

  test("Enter sends a typed question and keeps it out of the box", async () => {
    const { terminal, calls } = await shown();
    await typeEach(terminal, "Is MFA on?");
    await terminal.type(KEYS.enter);
    expect(calls.submit).toEqual(["Is MFA on?"]);
    expect(terminal.lastFrame()).not.toContain("› Is MFA on?");
  });

  test("a slash command with its words runs the action", async () => {
    const { terminal, calls } = await shown();
    await typeEach(terminal, "/search mfa");
    await terminal.type(KEYS.enter);
    expect(calls.invoke).toEqual([["search", { query: "mfa" }]]);
  });

  test("typing / lists the commands and Tab completes the first", async () => {
    const { terminal } = await shown();
    await typeEach(terminal, "/se");
    expect(terminal.lastFrame()).toContain("/search");
    await terminal.type("\t");
    expect(terminal.lastFrame()).toContain("› /search ");
  });

  test("Ctrl-O runs the model picker and Ctrl-S the settings", async () => {
    const { terminal, calls } = await shown();
    await terminal.type("\u000f");
    await terminal.type("\u0013");
    expect(calls.invoke.map(([id]) => id)).toEqual(["models", "settings"]);
  });

  test("Ctrl-K opens the palette; typing narrows it and Enter runs the pick", async () => {
    const { terminal, calls } = await shown();
    await terminal.type("\u000b");
    expect(terminal.lastFrame()).toContain("Commands");
    await typeEach(terminal, "model");
    await terminal.type(KEYS.enter);
    expect(calls.invoke).toEqual([["models", {}]]);
  });

  test("a switch shows what it stands for, a page at a time", async () => {
    const { terminal, store } = await shown();
    const items = Array.from({ length: 9 }, (_, n) => `docs/file-${n}.md`);
    const fields = [{ kind: "toggle", name: "docs", label: "docs/ (9)", items }] as const;
    void store.ask({ kind: "form", title: "Documents", fields });
    await Bun.sleep(20);
    expect(terminal.lastFrame()).toContain("1 to 6 of 9");
    expect(terminal.lastFrame()).toContain("docs/file-5.md");
    expect(terminal.lastFrame()).not.toContain("docs/file-6.md");
    await terminal.type(KEYS.pageDown);
    expect(terminal.lastFrame()).toContain("4 to 9 of 9");
    expect(terminal.lastFrame()).toContain("docs/file-8.md");
  });

  test("a dialog takes the keys until it is answered", async () => {
    const { terminal, store, calls } = await shown();
    const answer = store.ask({
      kind: "select",
      title: "Provider",
      choices: [
        { value: "ollama", label: "ollama" },
        { value: "gemini", label: "gemini", hint: "hosted" },
      ],
    });
    await Bun.sleep(20);
    expect(terminal.lastFrame()).toContain("Provider");
    await terminal.type(KEYS.down);
    await terminal.type(KEYS.enter);
    expect(await answer).toEqual({ ok: true, value: "gemini" });
    expect(calls.submit).toEqual([]);
  });

  test("a masked answer is never drawn", async () => {
    const { terminal, store } = await shown();
    const answer = store.ask({ kind: "text", title: "Passphrase", mask: true });
    await Bun.sleep(20);
    await typeEach(terminal, "secret-pass");
    await terminal.type(KEYS.enter);
    expect(await answer).toEqual({ ok: true, value: "secret-pass" });
    expect(terminal.output()).not.toContain("secret-pass");
  });

  test("? on an empty box shows the keys; any key goes back", async () => {
    const { terminal } = await shown();
    await terminal.type("?");
    expect(terminal.lastFrame()).toContain("command palette");
    await terminal.type("x");
    expect(terminal.lastFrame()).not.toContain("command palette");
  });

  test("Esc stops cancellable work; Ctrl-C needs pressing twice to quit", async () => {
    const { terminal, store, calls } = await shown();
    store.set({ busy: { title: "Ingesting", steps: [], startedAt: 0, cancellable: true } });
    await Bun.sleep(20);
    await terminal.type(KEYS.escape);
    await Bun.sleep(60);
    expect(calls.cancel).toBe(1);
    await terminal.type("\u0003");
    expect(calls.quit).toBe(0);
    expect(terminal.lastFrame()).toContain("Press Ctrl-C again");
    await terminal.type("\u0003");
    expect(calls.quit).toBe(1);
  });
});

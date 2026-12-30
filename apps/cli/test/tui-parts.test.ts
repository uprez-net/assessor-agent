import { describe, expect, test } from "bun:test";
import { type AskReport, EngagementId, ModelProvider } from "@aa/core";
import { createShellStore, KEYMAP } from "@aa/ui";
import { parseDate } from "#src/options.ts";
import { TUI_ACTIONS } from "#src/tui/actions/index.ts";
import { keymapText } from "#src/tui/actions/system.ts";
import { showAnswer } from "#src/tui/chat.ts";
import { warningText } from "#src/tui/deps.ts";
import { parseControls, parsedField, requiredField } from "#src/tui/fields.ts";
import { providerChoices } from "#src/tui/model-picker.ts";
import { tuiPrompter } from "#src/tui/prompter.ts";
import { STOPPING, UNEXPECTED, workRunner } from "#src/tui/work.ts";

const clock = () => 1_000;

describe("the app's actions", () => {
  test("ids and slash commands are unique, and each has a title and a group", () => {
    const ids = TUI_ACTIONS.map((a) => a.id);
    expect(new Set(ids).size).toBe(ids.length);
    const slashes = TUI_ACTIONS.flatMap((a) => (a.slash === undefined ? [] : [a.slash]));
    expect(new Set(slashes).size).toBe(slashes.length);
    for (const action of TUI_ACTIONS) {
      expect(action.title.length).toBeGreaterThan(0);
      expect(action.group.length).toBeGreaterThan(0);
    }
  });

  test("the shortcuts the screen sends reach an action", () => {
    for (const id of ["models", "settings", "review"]) expect(ids()).toContain(id);
  });

  test("every command a session needs is there", () => {
    const wanted = [
      "ask",
      "map",
      "gaps",
      "review",
      "ingest",
      "search",
      "index-rebuild",
      "import",
      "connections",
      "models",
      "model-list",
      "model-test",
      "model-defaults",
      "model-forget-key",
      "rfi-list",
      "rfi-add",
      "rfi-answer",
      "rfi-close",
      "memory-add",
      "memory-list",
      "memory-search",
      "memory-edit",
      "memory-delete",
      "controls-list",
      "controls-diff",
      "scope-set",
      "scope-list",
      "rules-show",
      "rules-set",
      "export",
      "seal",
      "seal-verify",
      "audit-verify",
      "audit-export",
      "settings",
      "doctor",
      "support",
      "help",
      "clear",
      "lock",
      "switch",
      "destroy",
      "quit",
    ];
    expect(ids()).toEqual(expect.arrayContaining(wanted));
  });

  test("a restField is one of the action's own fields", () => {
    for (const action of TUI_ACTIONS.filter((a) => a.restField !== undefined)) {
      expect(action.fields.map((f) => f.name)).toContain(action.restField as string);
    }
  });

  test("/help prints the same keys as the help screen", () => {
    const text = keymapText();
    for (const section of KEYMAP) {
      expect(text).toContain(section.title);
      for (const key of section.keys) expect(text).toContain(key.does);
    }
  });
});

const ids = () => TUI_ACTIONS.map((a) => a.id);

describe("form fields read with the CLI's own parsers", () => {
  test("empty is undefined, a bad value is a user error naming the field", () => {
    expect(parsedField({ due: "" }, "due", "Due", parseDate)).toEqual({
      ok: true,
      value: undefined,
    });
    const bad = parsedField({ due: "tomorrow" }, "due", "Due", parseDate);
    expect(bad.ok ? null : bad.error.code).toBe("USER_INVALID_ARGUMENT");
    expect(bad.ok ? "" : bad.error.message).toStartWith("Due: ");
    const missing = requiredField({}, "due", "Due", parseDate);
    expect(missing.ok ? "" : missing.error.message).toBe("Due: give a value");
  });

  test("controls are split on commas and spaces, each checked as --control is", () => {
    expect(parseControls("ISM-0001, ISM-0002 ISM-0003").map(String)).toEqual([
      "ISM-0001",
      "ISM-0002",
      "ISM-0003",
    ]);
    expect(() => parseControls("not-a-control")).toThrow();
  });
});

describe("the prompter of the app", () => {
  test("asks in dialogs, and Esc is a cancel", async () => {
    const store = createShellStore();
    const prompter = tuiPrompter(store);
    const asked = prompter.text({ message: "Engagement name" });
    const dialog = store.get().dialog;
    expect(dialog?.kind).toBe("text");
    store.answer(dialog?.id ?? 0, { ok: true, value: "Synthetic" });
    expect(await asked).toEqual({ ok: true, value: "Synthetic" });

    const cancelled = prompter.password({ message: "Passphrase" });
    expect(store.get().dialog).toMatchObject({ kind: "text", mask: true });
    store.answer(store.get().dialog?.id ?? 0, { ok: false });
    expect((await cancelled).ok).toBe(false);
  });

  test("a confirmation starts on yes, as at the command line, and a select keeps its choices", async () => {
    const store = createShellStore();
    const prompter = tuiPrompter(store);
    const confirmed = prompter.confirm({ message: "Make a recovery key?" });
    expect(store.get().dialog).toMatchObject({ kind: "confirm", initial: true });
    store.answer(store.get().dialog?.id ?? 0, { ok: true, value: true });
    expect(await confirmed).toEqual({ ok: true, value: true });

    const choices = [
      { value: "env", label: "a variable" },
      { value: "none", label: "no key" },
    ];
    const picked = prompter.select({ message: "Where is the API key?", choices });
    store.answer(store.get().dialog?.id ?? 0, { ok: true, value: "made-up" });
    expect((await picked).ok).toBe(false);
  });
});

describe("the setup questions' explanations in the app", () => {
  test("help shows under the question, choices keep their hints, a warning stays one", async () => {
    const store = createShellStore();
    const prompter = tuiPrompter(store);
    const named = prompter.text({
      message: "Engagement name",
      help: "A label you will recognise.",
    });
    expect(store.get().dialog).toMatchObject({
      title: "Engagement name",
      message: "A label you will recognise.",
    });
    store.answer(store.get().dialog?.id ?? 0, { ok: true, value: "Synthetic" });
    await named;

    const choices = [{ value: "NC", label: "NC: NON-CLASSIFIED", hint: "local or hosted" }];
    const picked = prompter.select({ message: "System classification", help: "Why.", choices });
    expect(store.get().dialog).toMatchObject({ message: "Why.", choices });
    store.answer(store.get().dialog?.id ?? 0, { ok: true, value: "NC" });
    expect(await picked).toEqual({ ok: true, value: "NC" });

    const allowed = prompter.confirm({
      message: "Allow the hosted service?",
      help: "Excerpts would be sent.",
      initialValue: false,
      danger: true,
    });
    expect(store.get().dialog).toMatchObject({
      kind: "confirm",
      title: "Allow the hosted service?",
      message: "Excerpts would be sent.",
      initial: false,
      danger: true,
    });
    store.answer(store.get().dialog?.id ?? 0, { ok: true, value: false });
    expect(await allowed).toEqual({ ok: true, value: false });
  });
});

describe("the work runner", () => {
  test("shows the stages and progress, then clears the busy view", async () => {
    const store = createShellStore();
    const runner = workRunner(store, clock);
    let seen: unknown;
    await runner.run("Ingesting", true, async (work) => {
      work.stage("Parsing");
      work.progress(1, 3);
      work.stage("Indexing");
      seen = store.get().busy;
    });
    expect(seen).toMatchObject({
      title: "Ingesting",
      progress: { done: 1, total: 3 },
      steps: [
        { label: "Parsing", state: "done" },
        { label: "Indexing", state: "active" },
      ],
    });
    expect(store.get().busy).toBeNull();
    expect(runner.running()).toBe(false);
  });

  test("Esc stops only cancellable work, through its signal", async () => {
    const store = createShellStore();
    const runner = workRunner(store, clock);
    let aborted = false;
    await runner.run("Ingesting", true, async (work) => {
      runner.cancel();
      aborted = work.signal.aborted;
    });
    expect(aborted).toBe(true);
    expect(store.get().entries.map((e) => ("text" in e ? e.text : ""))).toContain(STOPPING);
    await runner.run("Mapping", false, async (work) => {
      runner.cancel();
      aborted = work.signal.aborted;
    });
    expect(aborted).toBe(false);
  });

  test("a thrown error is shown as a fixed notice, never its message", async () => {
    const store = createShellStore();
    await workRunner(store, clock).run("Mapping", false, async () => {
      throw new Error("synthetic secret detail");
    });
    const texts = store.get().entries.map((e) => ("text" in e ? e.text : ""));
    expect(texts).toEqual([UNEXPECTED]);
  });
});

describe("warnings", () => {
  test("lose the CLI prefix and line end in a notice", () => {
    expect(warningText("aa: warning: hosted provider in use\n")).toBe("hosted provider in use");
    expect(warningText("plain\n")).toBe("plain");
  });
});

describe("the provider dropdown", () => {
  test("lists every provider, marks the one in use and says which are hosted and where the key is", () => {
    const choices = providerChoices("ollama");
    expect(choices.map((c) => c.value)).toEqual([...ModelProvider.options]);
    const hint = (value: string) => choices.find((c) => c.value === value)?.hint ?? "";
    expect(hint("ollama")).toEndWith("· in use");
    expect(hint("ollama")).toStartWith("local server at http://127.0.0.1:11434");
    expect(hint("gemini")).toBe("hosted, key in GEMINI_API_KEY");
    expect(hint("openai-compatible")).toContain("your base URL");
  });
});

describe("an answer in the conversation", () => {
  const base = {
    engagementId: EngagementId.generate(),
    citations: [],
    spans: 0,
    model: "synthetic-model",
    promptVersion: "ask@4",
    keywordOnly: "model_unavailable",
  } as unknown as AskReport;
  const notes = (report: AskReport) => {
    const store = createShellStore();
    showAnswer(store, report);
    return store
      .get()
      .entries.filter((entry) => "text" in entry && String(entry.text).includes("keyword search"));
  };

  test.each(["no-evidence", "no-files", "failed"] as const)(
    "a %s report says once that the search ran by keyword alone",
    (status) => expect(notes({ ...base, status })).toHaveLength(1),
  );
});

import { describe, expect, test } from "bun:test";
import { type GuiEvent, GuiEvent as GuiEventSchema } from "@aa/core";
import { createShellStore } from "@aa/ui";
import { SECRET_PROMPTS } from "#src/engagement/secrets.ts";
import { answerProblem, bridgeStore, promptOf } from "#src/gui/bridge.ts";
import { secretPrompter } from "#src/gui/secrets.ts";
import { tuiPrompter } from "#src/tui/prompter.ts";
import { workRunner } from "#src/tui/work.ts";

const bridged = () => {
  const store = createShellStore();
  const events: GuiEvent[] = [];
  bridgeStore(store, (event) => events.push(GuiEventSchema.parse(event)));
  return { store, events };
};

describe("the shell store as events", () => {
  test("each dialog kind becomes its prompt, and a masked one has no initial value", () => {
    expect(
      promptOf({ id: 1, kind: "text", title: "Passphrase", mask: true, initial: "x" }),
    ).toEqual({
      promptId: 1,
      kind: "password",
      title: "Passphrase",
    });
    expect(
      promptOf({
        id: 2,
        kind: "select",
        title: "Pick",
        choices: [{ value: "a", label: "A" }],
        custom: "Other",
      }),
    ).toMatchObject({ kind: "select", choices: [{ value: "a", label: "A" }], custom: "Other" });
    expect(
      promptOf({
        id: 3,
        kind: "confirm",
        title: "Delete?",
        message: "Cannot be undone",
        danger: true,
      }),
    ).toMatchObject({ kind: "confirm", danger: true, message: "Cannot be undone" });
    expect(promptOf({ id: 4, kind: "form", title: "Form", fields: [] })).toMatchObject({
      kind: "form",
      fields: [],
    });
  });

  test("an answer is checked as the dialog checks it", () => {
    const text = {
      id: 1,
      kind: "text",
      title: "Name",
      validate: (v: string) => (v === "" ? "Type it" : undefined),
    } as const;
    expect(answerProblem(text, { ok: true, value: "" })).toBe("Type it");
    expect(answerProblem(text, { ok: true, value: true })).toBe("Type an answer");
    expect(answerProblem(text, { ok: false })).toBeUndefined();
    const select = {
      id: 2,
      kind: "select",
      title: "Pick",
      choices: [{ value: "a", label: "A" }],
    } as const;
    expect(answerProblem(select, { ok: true, value: "b" })).toBe("Choose one of the choices");
    expect(answerProblem({ ...select, custom: "Other" }, { ok: true, value: "b" })).toBeUndefined();
    expect(
      answerProblem(
        { id: 3, kind: "confirm", title: "Sure?", message: "" },
        { ok: true, value: "y" },
      ),
    ).toBe("Answer yes or no");
  });

  test("dialogs, output, notices and work become events; answers are never echoed", async () => {
    const { store, events } = bridged();
    const asked = tuiPrompter(store).password({ message: "Passphrase" });
    const shown = store.get().dialog;
    if (shown === null) throw new Error("no dialog");
    store.answer(shown.id, { ok: true, value: "synthetic secret" });
    expect(await asked).toEqual({ ok: true, value: "synthetic secret" });
    store.append({ kind: "output", title: "Ingest", text: "2 stored", tone: "plain" });
    store.append({ kind: "notice", text: "Careful", tone: "warning" });
    const runner = workRunner(store, () => 0);
    await runner.run("Ingest", true, async (work) => {
      work.stage("Hashing");
      work.progress(1, 2);
      work.stage("Parsing");
    });
    expect(events.map((event) => event.event)).toEqual([
      "prompt",
      "promptClosed",
      "output",
      "notice",
      "work",
      "stage",
      "progress",
      "stage",
      "workEnded",
    ]);
    expect(JSON.stringify(events)).not.toContain("synthetic secret");
  });

  test("work that throws ends as failed", async () => {
    const { store, events } = bridged();
    await workRunner(store, () => 0).run("Boom", false, async (work) => {
      work.stage("Trying");
      throw new Error("boom");
    });
    expect(events.find((event) => event.event === "workEnded")).toEqual({
      event: "workEnded",
      failed: true,
    });
  });
});

describe("secrets sent once in a request", () => {
  test("answer only their own masked prompts, then are dropped", async () => {
    const store = createShellStore();
    const prompter = secretPrompter(tuiPrompter(store));
    prompter.hold("passphrase", "synthetic passphrase");
    expect(await prompter.password({ message: SECRET_PROMPTS.newPassphrase })).toEqual({
      ok: true,
      value: "synthetic passphrase",
    });
    expect(await prompter.password({ message: SECRET_PROMPTS.repeatPassphrase })).toEqual({
      ok: true,
      value: "synthetic passphrase",
    });
    // The recovery code was not sent: the app is asked.
    const recovery = prompter.password({ message: SECRET_PROMPTS.recoveryCode });
    expect(store.get().dialog?.title).toBe(SECRET_PROMPTS.recoveryCode);
    store.cancelDialogs();
    expect((await recovery).ok).toBe(false);
    prompter.clear();
    const after = prompter.password({ message: SECRET_PROMPTS.passphrase });
    expect(store.get().dialog?.title).toBe(SECRET_PROMPTS.passphrase);
    store.cancelDialogs();
    expect((await after).ok).toBe(false);
  });
});

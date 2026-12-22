import { afterEach, describe, expect, setDefaultTimeout, test } from "bun:test";
import { rm } from "node:fs/promises";
import type { ProgramDeps } from "#src/program.ts";
import { auditTrail, NAME, newWorld, type World } from "./engagement-support.ts";
import { type Assessor, drivenTerminal, opened } from "./tui-support.ts";

setDefaultTimeout(30_000);

let world: World | undefined;
afterEach(async () => {
  if (world !== undefined) await rm(world.dataRoot, { recursive: true, force: true });
  world = undefined;
});

/** Runs `aa tui` against a fresh engagement with the assessor's moves; returns them both. */
async function session(
  drive: (assessor: Assessor) => Promise<void>,
  options: { args?: string[]; overrides?: Partial<ProgramDeps> } = {},
) {
  world = await newWorld();
  const report = await world.init();
  const id = report.engagementId;
  const terminal = drivenTerminal(drive);
  const args = options.args ?? ["--engagement", id];
  const run = await world.run(["tui", ...args], { appTerminal: terminal, ...options.overrides });
  if (terminal.failure() !== undefined) throw terminal.failure();
  return { id, run, world };
}

describe("aa tui", () => {
  test("needs a terminal, and says to run the commands one by one otherwise", async () => {
    world = await newWorld();
    const run = await world.run(["tui"], {
      appTerminal: { interactive: false, show: async () => {} },
    });
    expect(run.code).not.toBe(0);
    expect(run.stderr).toContain("aa tui is interactive and needs a terminal");
  });

  test("opens --engagement with the keychain, shows its name and class, and locks on quit", async () => {
    const { id, world: w } = await session(async (a) => {
      await opened(a);
      const segments = a.store.get().header.segments.map((s) => `${s.label} ${s.value}`);
      expect(segments).toContain("class P");
      expect(a.transcript()).toContain(`Unlocked ${NAME} with the keychain`);
      a.controller.quit();
    });
    const locks = (await auditTrail(w, id)).filter((entry) => entry.action === "engagement.locked");
    expect(locks.map((entry) => entry.payload)).toContainEqual(
      expect.objectContaining({ reason: "exit" }),
    );
  });

  test("without --engagement the picker lists it by id; Enter opens it", async () => {
    world = await newWorld();
    const { engagementId } = await world.init();
    const terminal = drivenTerminal(async (a) => {
      const picker = await a.choose("Choose an engagement", engagementId);
      expect(picker.kind === "select" && picker.choices.map((c) => c.value)).toContain(
        engagementId,
      );
      await opened(a);
      a.controller.quit();
    });
    await world.run(["tui"], { appTerminal: terminal });
    expect(terminal.failure()).toBeUndefined();
  });

  test("every command runs from the app: models, rules and the audit check", async () => {
    await session(async (a) => {
      await opened(a);
      for (const id of ["model-list", "rules-show", "model-defaults"]) {
        a.controller.invoke(id, {});
        await a.idle();
      }
      a.controller.invoke("audit-verify", { publicKey: "" });
      await a.idle();
      const text = a.transcript();
      expect(text).toContain("Model configuration of engagement");
      expect(text).toContain("Rule settings");
      expect(text).toContain("Audit");
      a.controller.quit();
    });
  });

  test("the model dropdown refuses a hosted provider for a PROTECTED engagement", async () => {
    await session(async (a) => {
      await opened(a);
      a.controller.invoke("models", {});
      await a.choose("Which model", "chat");
      await a.choose("Provider", "gemini");
      await a.idle();
      expect(a.transcript()).toMatch(/hosted/i);
      expect(
        a.store
          .get()
          .header.segments.map((s) => s.value)
          .join(" "),
      ).not.toContain("gemini");
      a.controller.quit();
    });
  });

  test("the model dropdown sets a local model, falling back to a typed name, and the header follows", async () => {
    const { id, world: w } = await session(async (a) => {
      await opened(a);
      a.controller.invoke("models", {});
      await a.choose("Which model", "chat");
      await a.choose("Provider", "openai-compatible");
      await a.choose("Base URL", "http://127.0.0.1:9/v1");
      // The key first, then the model from the provider's list (#267); this one cannot list.
      await a.choose("Where is the API key?", "none");
      await a.choose("Model name", "synthetic-model");
      await a.idle();
      expect(a.transcript()).toContain("the models could not be listed");
      const chat = a.store.get().header.segments.find((s) => s.label === "chat");
      expect(chat?.value).toContain("synthetic-model");
      a.controller.quit();
    });
    const actions = (await auditTrail(w, id)).map((entry) => entry.action);
    expect(actions).toContain("model.configured");
  });

  test("lock clears the conversation and asks to unlock; the keychain opens it again", async () => {
    await session(async (a) => {
      await opened(a);
      a.controller.invoke("lock", {});
      const menu = await a.pick("Engagement", "Unlock");
      expect(menu.kind === "select" && menu.message).toContain("Locked");
      expect(a.transcript()).not.toContain(`Unlocked ${NAME}`);
      await opened(a);
      expect(a.store.get().lockAt).not.toBeNull();
      a.controller.quit();
    });
  });

  test("settings stays open for one change after another until Esc", async () => {
    await session(async (a) => {
      await opened(a);
      a.controller.invoke("settings", {});
      await a.choose("Settings", "name");
      await a.choose("Your name", "Synthetic Assessor");
      await a.choose("Settings", "idle");
      await a.answer("Settings", { ok: false });
      await a.idle();
      expect(a.transcript()).toContain("locks after 15 minutes");
      a.controller.quit();
    });
  });
});

import { afterAll, beforeAll, describe, expect, test } from "bun:test";
import { rm } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { type MockModelServer, mockModelServer } from "@aa/llm/testing";
import type { ProgramDeps } from "#src/program.ts";
import { runProgram } from "./run-aa.ts";
import { drivenTerminal, until } from "./tui-support.ts";

const DATA_ROOT = join(tmpdir(), `aa-setup-${Bun.randomUUIDv7()}`);
const OK_SANDBOX: ProgramDeps["sandboxCheck"] = async () => ({
  name: "sandbox",
  status: "ok",
  detail: "stub",
});

/** A local model server that offers two models, as llama-server or Ollama would list them. */
let server: MockModelServer;
let endpoint = "";
const MODELS = () => Response.json({ data: [{ id: "qwen3-8b" }, { id: "qwen3-embedding" }] });
beforeAll(() => {
  server = mockModelServer();
  server.script(...Array.from({ length: 20 }, () => MODELS));
  endpoint = server.baseUrl;
});
afterAll(async () => {
  server.stop();
  await rm(DATA_ROOT, { recursive: true, force: true });
});

const setup = (args: string[], deps: Partial<ProgramDeps> = {}) =>
  runProgram({ sandboxCheck: OK_SANDBOX, ...deps }, ["setup", "--data-dir", DATA_ROOT, ...args]);

describe("aa setup --non-interactive (P13-T2)", () => {
  test("checks the server, lists its models and prints what to run next", async () => {
    const { code, stdout } = await setup([
      "--non-interactive",
      "--json",
      "--endpoint",
      endpoint,
      "--chat-model",
      "qwen3-8b",
    ]);
    expect(code).toBe(0);
    const report = JSON.parse(stdout);
    expect(report.server).toMatchObject({ provider: "llama-cpp", status: "ok" });
    // Each model with its kind, as the setup lists offer them per role (#265).
    expect(report.server.models.map((m: { id: string; kind: string }) => [m.id, m.kind])).toEqual([
      ["qwen3-8b", "chat"],
      ["qwen3-embedding", "embedding"],
    ]);
    expect(report.doctor.offline).toBe(true);
    expect(report.next[0]).toBe(`aa init --endpoint ${endpoint}`);
    expect(report.next[1]).toContain("--role chat --provider llama-cpp");
  }, 60_000);

  test("an unreachable server is reported, not a failure (silent installs run first)", async () => {
    const { code, stdout } = await setup([
      "--non-interactive",
      "--endpoint",
      "http://127.0.0.1:9/v1",
    ]);
    expect(code).toBe(0);
    expect(stdout).toContain("model server: llama-cpp at http://127.0.0.1:9/v1: failed");
    expect(stdout).toContain("Next:");
  }, 60_000);

  test("--from gives the answers, and a flag wins over the file", async () => {
    const file = join(tmpdir(), `aa-setup-answers-${Bun.randomUUIDv7()}.json`);
    await Bun.write(
      file,
      JSON.stringify({ endpoint, chatModel: "from-file", embeddingsModel: "e" }),
    );
    try {
      const { code, stdout } = await setup([
        "--non-interactive",
        "--json",
        "--from",
        file,
        "--chat-model",
        "from-flag",
      ]);
      expect(code).toBe(0);
      expect(JSON.parse(stdout)).toMatchObject({ chatModel: "from-flag", embeddingsModel: "e" });
    } finally {
      await rm(file, { force: true });
    }
  }, 60_000);

  test("a hosted provider needs --allow-hosted and is never contacted", async () => {
    const refused = await setup(["--non-interactive", "--provider", "openai"]);
    expect(refused.code).toBe(1);
    expect(refused.stderr).toContain("needs --allow-hosted");
    const allowed = await setup([
      "--non-interactive",
      "--json",
      "--provider",
      "openai",
      "--allow-hosted",
    ]);
    expect(allowed.code).toBe(0);
    expect(JSON.parse(allowed.stdout).server.status).toBe("skipped");
  }, 60_000);

  test("a bad answer file is refused; a failed doctor check exits 3", async () => {
    const missing = await setup(["--non-interactive", "--from", join(DATA_ROOT, "none.json")]);
    expect(missing.code).toBe(1);
    const failed = await setup(["--non-interactive", "--endpoint", endpoint], {
      sandboxCheck: async () => ({ name: "sandbox", status: "failed", detail: "planted" }),
    });
    expect(failed.code).toBe(3);
    expect(failed.stdout).toContain("sandbox failed: see INSTALL.md");
  }, 60_000);

  test("without --non-interactive it needs a terminal", async () => {
    const run = await setup([], { appTerminal: { interactive: false, show: async () => {} } });
    expect(run.code).toBe(1);
    expect(run.stderr).toContain("aa setup --non-interactive");
  });
});

describe("aa setup on screen (P13-T2)", () => {
  test("walks the six steps, reuses the model list, then hands over to the picker", async () => {
    const labels: string[] = [];
    const terminal = drivenTerminal(async (a) => {
      const label = () => a.store.get().header.segments[0]?.value ?? "";
      await a.choose("Start setup", "continue");
      labels.push("1 of 6 · Welcome");
      await a.choose("Model server", "llama-cpp");
      labels.push(label());
      await a.choose("Base URL of the server", endpoint);
      await a.choose("Model server checked", "continue");
      await a.choose("Chat model", "qwen3-8b");
      labels.push(label());
      await a.choose("Embeddings model", "qwen3-embedding");
      await a.choose("Models chosen", "continue");
      await a.choose("Keychain checked", "continue");
      await a.choose("Installation checked", "continue");
      await until(a.store, () => a.store.get().dialog?.title === "Setup is done", "the summary");
      labels.push(label());
      expect(a.transcript()).toContain(`aa init --endpoint ${endpoint}`);
      expect(a.transcript()).toContain("it offers 2 models");
      await a.choose("Setup is done", "continue");
      await until(
        a.store,
        () => a.store.get().dialog?.title.includes("engagement") === true,
        "the picker",
      );
      expect(a.store.get().header.title).not.toBe("Setup");
      a.controller.quit();
    });
    await setup([], { appTerminal: terminal });
    expect(terminal.failure()).toBeUndefined();
    expect(labels).toEqual([
      "1 of 6 · Welcome",
      "2 of 6 · Model server",
      "3 of 6 · Models per role",
      "6 of 6 · Summary",
    ]);
  }, 60_000);

  test("Leave setup stops at once and goes on to the picker", async () => {
    const terminal = drivenTerminal(async (a) => {
      await a.choose("Start setup", "leave");
      await until(
        a.store,
        () => a.store.get().dialog?.title.includes("engagement") === true,
        "the picker",
      );
      a.controller.quit();
    });
    await setup([], { appTerminal: terminal });
    expect(terminal.failure()).toBeUndefined();
  }, 60_000);
});

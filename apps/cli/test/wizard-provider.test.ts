import { describe, expect, test } from "bun:test";
import { join } from "node:path";
import { err, InitReport, ok } from "@aa/core";
import { parseManifest } from "#src/engagement/manifest.ts";
import { DEFAULT_ENDPOINT } from "#src/engagement/wizard.ts";
import type { Prompter } from "#src/prompt/prompter.ts";
import { NAME, newWorld, PASSPHRASE } from "./engagement-support.ts";

const CANCELLED = { code: "USER_CANCELLED", message: "cancelled" } as const;

/** A terminal that answers by question: each question's answer, else its default; logs each. */
function answeringPrompter(
  answers: Readonly<Record<string, string | boolean>>,
): Prompter & { asked: string[] } {
  const asked: string[] = [];
  const next = <T>(message: string, fallback?: unknown) => {
    asked.push(message);
    const answer =
      answers[message] ??
      (message.toLowerCase().includes("passphrase") ? PASSPHRASE : (fallback as string));
    return Promise.resolve(answer === undefined ? err(CANCELLED) : ok(answer as T));
  };
  const prompter = {
    interactive: true,
    asked,
    text: (q: { message: string; defaultValue?: string }) => next(q.message, q.defaultValue),
    select: (q: { message: string; initialValue?: string }) => next(q.message, q.initialValue),
    password: (q: { message: string }) => next(q.message),
    confirm: (q: { message: string; initialValue?: boolean }) => next(q.message, q.initialValue),
  };
  return prompter as unknown as Prompter & { asked: string[] };
}

const LOCAL_EMBEDDINGS = { "Search embeddings": "local" };
const ASKS_URL = "Model server base URL";
const BASE = ["init", "--name", NAME, "--class", "NC", "--ism", "2000.06", "--no-recovery"];
const KEY = ["--key-env", "SYNTHETIC_KEY", "--json"];

/**
 * `aa init --provider` at a terminal asks for the local server's address only when the provider
 * is a local server (#256): a pinned hosted provider and openai-compatible need none.
 */
describe("aa init --provider at a terminal: the server address question (#256)", () => {
  for (const provider of ["gemini", "openai", "anthropic", "openrouter"]) {
    test(`${provider}: no model server address is asked, and the local default is kept`, async () => {
      const world = await newWorld();
      const prompter = answeringPrompter(LOCAL_EMBEDDINGS);
      const result = await world.run(
        [...BASE, "--provider", provider, "--allow-hosted", "--model", "synthetic-model", ...KEY],
        { prompter, env: { SYNTHETIC_KEY: "unused" } },
      );
      expect(prompter.asked).not.toContain(ASKS_URL);
      expect(prompter.asked).not.toContain("Base URL");
      expect(result.code).toBe(0);
      const report = InitReport.parse(JSON.parse(result.stdout));
      const manifest = parseManifest(await Bun.file(join(report.path, "engagement.toml")).text());
      expect(manifest.ok && manifest.value.endpoint).toBe(DEFAULT_ENDPOINT);
    });
  }

  test("openai-compatible with --base-url: neither address is asked again", async () => {
    const world = await newWorld();
    const prompter = answeringPrompter(LOCAL_EMBEDDINGS);
    const result = await world.run(
      [
        ...BASE,
        "--provider",
        "openai-compatible",
        "--base-url",
        "https://models.example.test/v1/",
        "--allow-hosted",
        "--model",
        "synthetic-model",
        ...KEY,
      ],
      { prompter, env: { SYNTHETIC_KEY: "unused" } },
    );
    expect(prompter.asked).not.toContain(ASKS_URL);
    expect(prompter.asked).not.toContain("Base URL");
    expect(result.code).toBe(0);
  });

  for (const provider of ["llama-cpp", "ollama", "vllm"]) {
    test(`${provider}: the local server's address is still asked, as before`, async () => {
      const world = await newWorld();
      const prompter = answeringPrompter({});
      await world.run([...BASE, "--provider", provider, "--model", "synthetic-model", "--json"], {
        prompter,
        env: {},
      });
      expect(prompter.asked).toContain(ASKS_URL);
    });
  }

  test("the hosted gate is unchanged: a hosted provider on an OS engagement exits 2", async () => {
    const world = await newWorld();
    const prompter = answeringPrompter(LOCAL_EMBEDDINGS);
    const args = ["init", "--name", NAME, "--class", "OS", "--ism", "2000.06", "--no-recovery"];
    const result = await world.run(
      [...args, "--provider", "gemini", "--allow-hosted", "--model", "m", ...KEY],
      { prompter, env: {} },
    );
    expect(result.code).toBe(2);
    expect(prompter.asked).not.toContain(ASKS_URL);
  });
});

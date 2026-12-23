import { describe, expect, onTestFinished, test } from "bun:test";
import { ApiKeySource, type ModelEndpoint, ModelEndpointUrl } from "@aa/core";
import { type Handler, mockModelServer, routeHostedTo } from "@aa/llm/testing";
import { baselineConfig, withRole } from "#src/model/config.ts";
import { askInitModel, type InitModelContext } from "#src/model/init-choice.ts";
import { nonInteractivePrompter } from "#src/prompt/prompter.ts";
import { scriptedPrompter } from "./engagement-support.ts";

const LOCAL = ModelEndpointUrl.parse("http://127.0.0.1:8080/v1");
const hosted: ModelEndpoint = {
  provider: "openai",
  baseUrl: "https://api.openai.com/v1/",
  model: "gpt-4.1-mini",
  apiKey: ApiKeySource.parse({ from: "env", variable: "OPENAI_API_KEY" }),
};
const local: ModelEndpoint = { ...baselineConfig(LOCAL).chat, model: "synthetic" };

describe("withRole: what --allow-hosted is recorded for", () => {
  test("a hosted role takes this command's --allow-hosted, and only that", () => {
    expect(withRole(baselineConfig(LOCAL), "chat", hosted, true).allowHosted).toBe(true);
    const allowed = withRole(baselineConfig(LOCAL), "chat", hosted, true);
    expect(withRole(allowed, "chat", hosted, false).allowHosted).toBe(false);
  });

  test("a local role keeps it only while the other role stays hosted", () => {
    const allowed = withRole(baselineConfig(LOCAL), "chat", hosted, true);
    expect(withRole(allowed, "embeddings", local, false).allowHosted).toBe(true);
    expect(withRole(allowed, "chat", local, false).allowHosted).toBe(false);
    expect(withRole(baselineConfig(LOCAL), "chat", local, true).allowHosted).toBe(false);
  });
});

/** The hosted providers' model lists, answered in turn by a local mock server (no network). */
function hostedLists(...handlers: Handler[]) {
  const server = mockModelServer();
  onTestFinished(() => server.stop());
  server.script(...handlers);
  routeHostedTo(server);
  return { server };
}

describe("the init wizard's chat model question", () => {
  const context = (
    classification: "NC" | "P",
    answers: (string | boolean)[],
    env: Record<string, string> = {},
  ) => {
    const prompter = scriptedPrompter(answers);
    const lines: string[] = [];
    const ctx: InitModelContext = {
      classification,
      endpoint: LOCAL,
      insecureLan: false,
      prompter,
      env,
      warn: (line) => void lines.push(line),
    };
    return { ctx, prompter, lines };
  };

  test("is not asked for a classified engagement: the local server is kept", async () => {
    const { ctx, prompter } = context("P", []);
    expect(await askInitModel({}, ctx)).toEqual({ ok: true, value: null });
    expect(prompter.asked).toEqual([]);
  });

  test("offers local (the default) or hosted on an NC engagement", async () => {
    const kept = context("NC", ["local"]);
    expect(await askInitModel({}, kept.ctx)).toEqual({ ok: true, value: null });
    expect(kept.prompter.asked).toEqual(["Chat model"]);

    const listed = hostedLists(() =>
      Response.json({
        data: [
          { type: "model", id: "claude-synthetic", max_input_tokens: 200_000, max_tokens: 8192 },
        ],
        has_more: false,
      }),
    );
    const answers = ["anthropic", "env", "ANTHROPIC_API_KEY", "claude-synthetic"];
    const { ctx, prompter, lines } = context("NC", answers, { ANTHROPIC_API_KEY: "sk-synthetic" });
    const chosen = await askInitModel({ allowHosted: true }, ctx);
    if (!chosen.ok || chosen.value === null) throw new Error("no hosted choice");
    // The key first, then the model from the provider's list, sent with that key (#267).
    expect(prompter.asked).toEqual([
      "Chat model",
      "Where is the API key?",
      "Name of the environment variable that holds the key",
      "Model (1 offered)",
    ]);
    expect(listed.server.requests[0]?.headers.authorization).toBe("Bearer sk-synthetic");
    expect(chosen.value.config.chat).toMatchObject({
      provider: "anthropic",
      model: "claude-synthetic",
      apiKey: { from: "env", variable: "ANTHROPIC_API_KEY" },
      facts: { contextWindow: 200_000, maxOutputTokens: 8192 },
    });
    // No embeddings question: Anthropic has none, and says so in one line.
    expect(chosen.value.config.embeddings.provider).toBe("llama-cpp");
    expect(lines.join("")).toContain("anthropic serves no embeddings models");
    // The hosted warning waits until the engagement is made (#122).
    expect(chosen.value.hosted).toEqual(["chat"]);
    expect(lines.join("")).not.toContain("hosted model provider");
    expect(lines.join("")).not.toContain("is not set");
  });

  test("a hosted pick is asked about first, and no keeps the local server", async () => {
    const { ctx, prompter, lines } = context("NC", ["openai", false]);
    expect(await askInitModel({}, ctx)).toEqual({ ok: true, value: null });
    expect(prompter.asked).toEqual([
      "Chat model",
      "Allow the hosted service api.openai.com for this engagement?",
    ]);
    expect(lines.join("")).toContain("the local model server is kept");
  });

  test("yes allows it, any variable can hold the key, and embeddings can use the same provider", async () => {
    const ids = {
      data: [{ id: "models/gemini-synthetic" }, { id: "models/gemini-embedding-001" }],
    };
    const native = {
      models: [
        {
          name: "models/gemini-synthetic",
          supportedGenerationMethods: ["generateContent"],
          inputTokenLimit: 1_048_576,
          outputTokenLimit: 65_536,
        },
        { name: "models/gemini-embedding-001", supportedGenerationMethods: ["embedContent"] },
      ],
    };
    const json = (body: object) => () => Response.json(body);
    hostedLists(json(ids), json(native), json(ids), json(native));
    // The chat list, then the embeddings list with the provider's usual model offered first.
    const answers = [
      "gemini",
      true,
      "env",
      "MY_GEMINI_KEY",
      "gemini-synthetic",
      "same",
      "gemini-embedding-001",
    ];
    const { ctx, prompter, lines } = context("NC", answers);
    const chosen = await askInitModel({}, ctx);
    if (!chosen.ok || chosen.value === null) throw new Error("no hosted choice");
    expect(prompter.asked.slice(-2)).toEqual(["Search embeddings", "Model (1 offered)"]);
    expect(prompter.initials.at(-1)).toBe("gemini-embedding-001");
    const key = { from: "env", variable: "MY_GEMINI_KEY" };
    expect(chosen.value.config).toMatchObject({
      allowHosted: true,
      chat: {
        provider: "gemini",
        model: "gemini-synthetic",
        apiKey: key,
        facts: { contextWindow: 1_048_576, maxOutputTokens: 65_536 },
      },
      embeddings: { provider: "gemini", model: "gemini-embedding-001", apiKey: key },
    });
    // The chat model's limits are not the embeddings model's.
    expect(chosen.value.config.embeddings.facts).toBeUndefined();
    expect(chosen.value.hosted).toEqual(["chat", "embeddings"]);
    expect(lines.join("")).not.toContain("hosted model provider");
    expect(lines.join("")).toContain("MY_GEMINI_KEY is not set in this shell");
  });

  test("with no terminal, a hosted provider without --allow-hosted is refused with exit 2", async () => {
    const { ctx } = context("NC", []);
    const options = { provider: "openai", model: "gpt-synthetic" } as const;
    const refused = await askInitModel(options, { ...ctx, prompter: nonInteractivePrompter });
    expect(refused).toMatchObject({
      ok: false,
      error: { code: "SECURITY_HOSTED_PROVIDER_REFUSED" },
    });
  });
});

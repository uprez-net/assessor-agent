import { beforeEach, describe, expect, test } from "bun:test";
import {
  ApiKey,
  type ModelInfo,
  type ModelProvider,
  modelsForRole,
  providerBaseUrl,
} from "@aa/core";
import type { EndpointPolicy } from "#src/allow-list.ts";
import { listModelInfo } from "#src/catalogue/catalogue.ts";
import { catalogueServer } from "./catalogue-server.ts";
import { routeHostedTo } from "./hosted-route.ts";

const HOSTED: EndpointPolicy = { classification: "NC", allowHosted: true, insecureLan: false };
const server = catalogueServer();
const parsedKey = ApiKey.from("sk-synthetic-catalogue-123");
if (!parsedKey.ok) throw new Error("key");
const KEY = parsedKey;

beforeEach(() => server.reset());

async function listed(provider: ModelProvider, policy = HOSTED): Promise<ModelInfo[]> {
  const route = routeHostedTo(server);
  const baseUrl = providerBaseUrl(provider) ?? "";
  const result = await listModelInfo({ provider, baseUrl }, { policy, env: {}, apiKey: KEY.value });
  if (!result.ok) throw new Error(result.error.message);
  expect(route.asked.every((url) => url.startsWith(new URL(baseUrl).origin))).toBe(true);
  return result.value.models;
}

const byId = (models: readonly ModelInfo[]) =>
  Object.fromEntries(models.map((model) => [model.id, model]));
const ids = (models: readonly ModelInfo[]) => models.map((model) => model.id);

describe("OpenAI: ids only, classified (inferred)", () => {
  test("chat, reasoning, embedding, audio, image and moderation models are told apart", async () => {
    server.route("GET /v1/models", "openai-models.json");
    const models = byId(await listed("openai"));
    const kinds = Object.fromEntries(Object.entries(models).map(([id, m]) => [id, m.kind]));
    expect(kinds).toEqual({
      "gpt-5.5": "chat",
      "gpt-4.1-mini": "chat",
      "o4-mini": "reasoning",
      "text-embedding-3-small": "embedding",
      "text-embedding-3-large": "embedding",
      "whisper-1": "audio",
      "tts-1-hd": "audio",
      "dall-e-3": "image",
      "gpt-image-1": "image",
      "omni-moderation-latest": "moderation",
      "gpt-realtime": "audio",
    });
    expect(Object.values(models).every((m) => m.source === "inferred")).toBe(true);
  });

  test("the role filters keep chat and reasoning for chat, embedding for embeddings", async () => {
    server.route("GET /v1/models", "openai-models.json");
    const models = await listed("openai");
    expect(ids(modelsForRole(models, "chat"))).toEqual(["gpt-5.5", "gpt-4.1-mini", "o4-mini"]);
    expect(ids(modelsForRole(models, "embeddings"))).toEqual([
      "text-embedding-3-large",
      "text-embedding-3-small",
    ]);
    expect(server.seen[0]?.authorization).toBe("Bearer sk-synthetic-catalogue-123");
  });
});

describe("Anthropic", () => {
  test("every model is chat; token limits are used when the reply has them", async () => {
    server.route("GET /v1/models", "anthropic-models.json");
    const models = byId(await listed("anthropic"));
    expect(models["claude-sonnet-5-5"]).toMatchObject({
      kind: "chat",
      source: "listed",
      displayName: "Claude Sonnet 5.5",
      contextWindow: 1000000,
      maxOutputTokens: 128000,
    });
    expect(models["claude-haiku-4-5-20251001"]).not.toHaveProperty("contextWindow");
  });
});

describe("Gemini (recorded)", () => {
  test("the native list adds limits and methods; embedContent means embedding", async () => {
    server.route("GET /v1beta/openai/models", "gemini-openai-models.json");
    server.route("GET /v1beta/models", "gemini-native-models.json");
    const models = byId(await listed("gemini"));
    expect(models["gemini-3.5-flash"]).toMatchObject({
      kind: "chat",
      source: "listed",
      contextWindow: 1048576,
      maxOutputTokens: 65536,
    });
    expect(models["gemini-embedding-001"]).toMatchObject({ kind: "embedding", source: "listed" });
    expect(models["gemini-embedding-001"]).not.toHaveProperty("maxOutputTokens");
    expect(models["gemini-2.5-flash-preview-tts"]?.kind).toBe("audio");
    expect(models["gemini-3.1-flash-image"]?.kind).toBe("image");
    expect(models["gemini-2.5-flash-native-audio-latest"]?.kind).toBe("audio");
    expect(models.aqa?.kind).toBe("other");
    expect(models["gemini-2.5-computer-use-preview-10-2025"]?.kind).toBe("other");
    const native = server.seen.find((s) => s.line.startsWith("GET /v1beta/models"));
    expect(native).toMatchObject({ googKey: "sk-synthetic-catalogue-123", authorization: null });
    expect(native?.line).toBe("GET /v1beta/models?pageSize=1000");
  });

  test("without the native list, the ids still classify", async () => {
    server.route("GET /v1beta/openai/models", "gemini-openai-models.json");
    const models = byId(await listed("gemini"));
    expect(models["gemini-embedding-2"]).toMatchObject({ kind: "embedding", source: "inferred" });
    expect(models["gemini-3.5-flash"]).not.toHaveProperty("contextWindow");
  });
});

describe("OpenRouter (recorded)", () => {
  test("modalities, limits and per-model parameters; embeddings from their own list", async () => {
    server.route("GET /api/v1/models", "openrouter-models.json");
    server.route("GET /api/v1/embeddings/models", "openrouter-embeddings.json");
    const models = await listed("openrouter");
    const by = byId(models);
    expect(by["openai/gpt-6.2-cyber"]).toMatchObject({
      kind: "reasoning",
      contextWindow: 1050000,
      maxOutputTokens: 128000,
      supportsJsonSchema: true,
      supportsSeed: true,
      supportsTemperature: false,
    });
    expect(by["google/gemini-nano-banana-3"]?.kind).toBe("image");
    expect(by["juice/juice-1"]).toMatchObject({ supportsJsonSchema: false, supportsSeed: false });
    expect(by["scaledown/toolcall-fast:free"]?.kind).toBe("chat");
    expect(by["cohere/embed-multilingual-v3.0"]).toMatchObject({
      kind: "embedding",
      source: "listed",
      contextWindow: 512,
    });
    expect(modelsForRole(models, "embeddings")).toHaveLength(3);
  });
});

describe("Vercel AI Gateway (recorded)", () => {
  test("type, context_window, max_tokens, tags and parameters", async () => {
    server.route("GET /v1/models", "vercel-models.json");
    const models = await listed("vercel-gateway");
    const by = byId(models);
    expect(by["anthropic/claude-haiku-4.5"]).toMatchObject({
      kind: "reasoning",
      source: "listed",
      displayName: "Claude Haiku 4.5",
      contextWindow: 200000,
      maxOutputTokens: 64000,
      supportsJsonSchema: true,
      supportsSeed: false,
    });
    expect(by["alibaba/qwen3-coder-30b-a3b"]?.kind).toBe("chat");
    expect(by["anthropic/claude-fable-5"]?.supportsTemperature).toBe(false);
    expect(by["openai/text-embedding-3-small"]).toMatchObject({ kind: "embedding" });
    expect(by["openai/text-embedding-3-small"]).not.toHaveProperty("maxOutputTokens");
    expect(by["bfl/flux-2-flex"]?.kind).toBe("image");
    expect(by["alibaba/happywan"]?.kind).toBe("other");
    expect(by["assemblyai/tts-1"]?.kind).toBe("audio");
    expect(by["cohere/rerank-v3.5"]?.kind).toBe("rerank");
    expect(ids(modelsForRole(models, "embeddings"))).toEqual([
      "alibaba/qwen3-embedding-0.6b",
      "openai/text-embedding-3-small",
    ]);
    expect(models.slice(0, 3).every((m) => m.kind === "chat" || m.kind === "reasoning")).toBe(true);
  });
});

describe("the hosted rules apply to a listing", () => {
  test.each(["OS", "P", "S", "TS"] as const)(
    "refused for %s with exit 2, nothing sent",
    async (c) => {
      const route = routeHostedTo(server);
      const baseUrl = providerBaseUrl("vercel-gateway") ?? "";
      const result = await listModelInfo(
        { provider: "vercel-gateway", baseUrl },
        { policy: { ...HOSTED, classification: c }, env: {}, apiKey: KEY.value },
      );
      expect(result).toMatchObject({
        ok: false,
        error: { code: "SECURITY_HOSTED_PROVIDER_REFUSED" },
      });
      expect(route.asked).toEqual([]);
    },
  );

  test("refused without the hosted consent", async () => {
    const route = routeHostedTo(server);
    const result = await listModelInfo(
      { provider: "openai", baseUrl: providerBaseUrl("openai") ?? "" },
      { policy: { ...HOSTED, allowHosted: false }, env: {}, apiKey: KEY.value },
    );
    expect(result.ok).toBe(false);
    expect(route.asked).toEqual([]);
  });

  test("a refused key is named as the key's fault", async () => {
    server.route("GET /v1/models", 401);
    const route = routeHostedTo(server);
    const result = await listModelInfo(
      { provider: "openai", baseUrl: providerBaseUrl("openai") ?? "" },
      { policy: HOSTED, env: {}, apiKey: KEY.value },
    );
    expect(result).toMatchObject({ ok: false, error: { code: "USER_INVALID_ARGUMENT" } });
    expect(route.asked).toHaveLength(1);
  });
});

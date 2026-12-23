import { beforeEach, describe, expect, test } from "bun:test";
import { readdir } from "node:fs/promises";
import { join } from "node:path";
import { modelsForRole } from "@aa/core";
import type { EndpointPolicy } from "#src/allow-list.ts";
import { listModelInfo } from "#src/catalogue/catalogue.ts";
import { catalogueServer } from "./catalogue-server.ts";

const POLICY: EndpointPolicy = { classification: "P", allowHosted: false, insecureLan: false };
const server = catalogueServer();
const options = { policy: POLICY, env: {}, apiKey: null };

beforeEach(() => server.reset());

const byId = <T extends { id: string }>(models: readonly T[]) =>
  Object.fromEntries(models.map((model) => [model.id, model]));

describe("llama-server (#265)", () => {
  test("single-model mode: meta from /v1/models, the running context and slots from /props", async () => {
    server.route("GET /v1/models", "llama-server-models.json");
    server.route("GET /props", "llama-server-props.json");
    const listed = await listModelInfo({ provider: "llama-cpp", baseUrl: server.baseUrl }, options);
    if (!listed.ok) throw new Error(listed.error.message);
    expect(listed.value).toEqual({
      slots: 4,
      models: [
        {
          id: "Qwen3-30B-A3B-Q4_K_M.gguf",
          kind: "chat",
          source: "inferred",
          contextWindow: 16384,
          parameters: "30.5B",
          sizeBytes: 18556686336,
          released: 1766400000,
          loaded: true,
        },
      ],
    });
    expect(server.seen.map((s) => s.line)).toEqual(["GET /v1/models", "GET /props"]);
  });

  test("router mode: every model with its status; an embedding model by its output modality", async () => {
    server.route("GET /v1/models", "llama-server-router-models.json");
    const listed = await listModelInfo({ provider: "llama-cpp", baseUrl: server.baseUrl }, options);
    if (!listed.ok) throw new Error(listed.error.message);
    const models = byId(listed.value.models);
    expect(models["qwen3-30b-a3b"]).toMatchObject({
      kind: "chat",
      loaded: true,
      contextWindow: 16384,
    });
    expect(models["qwen3-embedding-0.6b"]).toMatchObject({
      kind: "embedding",
      source: "listed",
      loaded: false,
    });
    expect(models["gemma-4-12b"]).toMatchObject({ loaded: false, contextWindow: 131072 });
    expect(listed.value.models[0]?.id).toBe("qwen3-30b-a3b");
    expect(modelsForRole(listed.value.models, "embeddings").map((m) => m.id)).toEqual([
      "qwen3-embedding-0.6b",
    ]);
    // /props needs a model name in router mode, so it is not asked.
    expect(server.seen.map((s) => s.line)).toEqual(["GET /v1/models"]);
  });

  test("an older server without /props still gives its plain list", async () => {
    server.route("GET /v1/models", "llama-server-models.json");
    const listed = await listModelInfo({ provider: "llama-cpp", baseUrl: server.baseUrl }, options);
    expect(listed.ok && listed.value.models[0]).toMatchObject({
      contextWindow: 40960,
      loaded: true,
    });
    expect(listed.ok && listed.value.slots).toBeUndefined();
  });
});

describe("Ollama (#265)", () => {
  test("tags, ps and show give sizes, loaded state, capabilities and lengths", async () => {
    server.route("GET /v1/models", "ollama-v1-models.json");
    server.route("GET /api/tags", "ollama-tags.json");
    server.route("GET /api/ps", "ollama-ps.json");
    server.route("POST /api/show", (body) => {
      const model = (body as { model?: string }).model ?? "";
      if (model.startsWith("qwen3-embedding")) return "ollama-show-embedding.json";
      return model.startsWith("qwen3") ? "ollama-show-qwen3.json" : "ollama-show-llama.json";
    });
    const listed = await listModelInfo({ provider: "ollama", baseUrl: server.baseUrl }, options);
    if (!listed.ok) throw new Error(listed.error.message);
    const models = byId(listed.value.models);
    expect(models["qwen3:32b"]).toMatchObject({
      kind: "reasoning",
      source: "listed",
      loaded: true,
      parameters: "32.8B",
      quantisation: "Q4_K_M",
      contextWindow: 40960,
    });
    expect(models["qwen3:32b"]).not.toHaveProperty("embeddingDimensions");
    expect(models["qwen3-embedding:0.6b"]).toMatchObject({
      kind: "embedding",
      loaded: false,
      embeddingDimensions: 1024,
      contextWindow: 32768,
    });
    expect(models["llama3.2:3b"]).toMatchObject({ kind: "chat", contextWindow: 131072 });
    const shows = server.seen.filter((s) => s.line === "POST /api/show").map((s) => s.body);
    expect(shows).toContainEqual({ model: "llama3.2:3b" });
  });

  test("a server with only /v1/models gives names classified from their ids", async () => {
    server.route("GET /v1/models", "ollama-v1-models.json");
    const listed = await listModelInfo({ provider: "ollama", baseUrl: server.baseUrl }, options);
    if (!listed.ok) throw new Error(listed.error.message);
    expect(byId(listed.value.models)["qwen3-embedding:0.6b"]).toMatchObject({
      kind: "embedding",
      source: "inferred",
    });
    expect(listed.value.models.every((m) => m.loaded === undefined)).toBe(true);
  });
});

describe("any local server", () => {
  test("vLLM's max_model_len is the context window", async () => {
    server.route("GET /v1/models", "vllm-models.json");
    const listed = await listModelInfo({ provider: "vllm", baseUrl: server.baseUrl }, options);
    expect(listed.ok && listed.value.models).toEqual([
      {
        id: "Qwen/Qwen3-32B",
        kind: "chat",
        source: "inferred",
        contextWindow: 32768,
        released: 1766400000,
      },
    ]);
  });

  test("a refused list fails the listing, naming the status", async () => {
    server.route("GET /v1/models", 500);
    const listed = await listModelInfo({ provider: "llama-cpp", baseUrl: server.baseUrl }, options);
    expect(listed).toMatchObject({ ok: false, error: { code: "INTERNAL_MODEL_UNAVAILABLE" } });
    expect(!listed.ok && listed.error.message).toContain("HTTP 500");
  });

  test("no code in the catalogue loads, unloads or downloads a model", async () => {
    const dir = join(import.meta.dir, "..", "src", "catalogue");
    for (const file of await readdir(dir)) {
      const source = await Bun.file(join(dir, file)).text();
      expect(source).not.toMatch(/models\/(?:load|unload)|\/api\/(?:pull|delete|create|copy|push)/);
    }
  });
});

import { describe, expect, test } from "bun:test";
import { ApiKeyEnvVar, ModelProvider } from "@aa/core";
import { classifyEndpoint } from "#src/endpoint-host.ts";
import { endpointIsPinnedBase, PROVIDER_HOSTS } from "#src/provider-hosts.ts";
import {
  authHeaders,
  checkEmbeddingsProvider,
  PROVIDER_REGISTRY,
  providerProfile,
  requestShape,
} from "#src/provider-registry.ts";
import { replyCap } from "#src/wire.ts";

describe("PROVIDER_REGISTRY", () => {
  test("has one row for every provider id", () => {
    expect(Object.keys(PROVIDER_REGISTRY).sort()).toEqual([...ModelProvider.options].sort());
  });

  test("pins decision 0002's hosted base URLs and key variables", () => {
    const pinned = Object.entries(PROVIDER_REGISTRY).flatMap(([id, row]) =>
      row.base.kind === "pinned" ? [[id, row.base.url, row.keyVariable]] : [],
    );
    expect(pinned).toEqual([
      ["openai", "https://api.openai.com/v1/", "OPENAI_API_KEY"],
      ["anthropic", "https://api.anthropic.com/v1/", "ANTHROPIC_API_KEY"],
      ["gemini", "https://generativelanguage.googleapis.com/v1beta/openai/", "GEMINI_API_KEY"],
      ["openrouter", "https://openrouter.ai/api/v1/", "OPENROUTER_API_KEY"],
      ["vercel-gateway", "https://ai-gateway.vercel.sh/v1/", "AI_GATEWAY_API_KEY"],
    ]);
    expect(PROVIDER_HOSTS).toEqual({
      openai: "api.openai.com",
      anthropic: "api.anthropic.com",
      gemini: "generativelanguage.googleapis.com",
      openrouter: "openrouter.ai",
      "vercel-gateway": "ai-gateway.vercel.sh",
    });
  });

  test("local server ids default to a loopback address and need no key", () => {
    for (const id of ["llama-cpp", "ollama", "vllm"] as const) {
      const { base, keyVariable } = providerProfile(id);
      expect(base.kind).toBe("default");
      if (base.kind === "default") expect(classifyEndpoint(base.url)).toBe("loopback");
      expect(keyVariable).toBeNull();
    }
    expect(providerProfile("openai-compatible").base).toEqual({ kind: "user" });
  });

  test("every default key variable is one ApiKeyEnvVar accepts", () => {
    for (const { keyVariable } of Object.values(PROVIDER_REGISTRY)) {
      if (keyVariable !== null) expect(ApiKeyEnvVar.safeParse(keyVariable).success).toBe(true);
    }
  });

  test("records each provider's request shape (review N10)", () => {
    const shape = Object.fromEntries(
      Object.entries(PROVIDER_REGISTRY).map(([id, row]) => [
        id,
        [
          row.maxTokensField,
          row.seed,
          row.jsonSchema,
          row.embeddings,
          row.temperature,
          row.embeddingDimensions,
        ],
      ]),
    );
    expect(shape).toEqual({
      "llama-cpp": ["max_tokens", true, true, "yes", true, false],
      ollama: ["max_tokens", true, true, "yes", true, false],
      vllm: ["max_tokens", true, true, "yes", true, false],
      openai: ["max_completion_tokens", true, true, "yes", true, true],
      anthropic: ["max_tokens", false, false, "no", false, false],
      gemini: ["max_tokens", false, true, "yes", true, false],
      openrouter: ["max_tokens", false, false, "yes", true, true],
      "vercel-gateway": ["max_tokens", false, true, "yes", true, true],
      "openai-compatible": ["max_tokens", false, false, "if_offered", true, false],
    });
  });

  test("sends the key as a bearer token", () => {
    expect(authHeaders("bearer", "sk-synthetic")).toEqual({ authorization: "Bearer sk-synthetic" });
  });
});

describe("endpointIsPinnedBase", () => {
  test.each([
    ["openai", "https://api.openai.com/v1", true],
    ["openai", "https://api.openai.com/v1/", true],
    ["openai", "https://api.openai.com/v1/chat", false],
    ["openai", "https://api.openai.com/", false],
    ["anthropic", "https://api.anthropic.com/v1", true],
    ["gemini", "https://generativelanguage.googleapis.com/v1beta/openai", true],
    ["gemini", "https://generativelanguage.googleapis.com/v1beta", false],
    ["openrouter", "https://openrouter.ai/api/v1", true],
    ["openrouter", "https://openrouter.ai:8443/api/v1", false],
    ["vercel-gateway", "https://ai-gateway.vercel.sh/v1", true],
    ["vercel-gateway", "https://ai-gateway.vercel.sh/v2", false],
    ["openai-compatible", "https://api.groq.com/openai/v1", true],
    ["llama-cpp", "http://127.0.0.1:9999/anything", true],
  ] as const)("%s at %s: %p", (provider, url, expected) => {
    expect(endpointIsPinnedBase(provider, new URL(url))).toBe(expected);
  });
});

describe("checkEmbeddingsProvider", () => {
  test("refuses a provider with no embeddings endpoint", () => {
    for (const id of ["anthropic"] as const) {
      expect(checkEmbeddingsProvider(id)).toMatchObject({
        ok: false,
        error: { code: "USER_INVALID_ARGUMENT" },
      });
    }
    for (const id of [
      "llama-cpp",
      "openai",
      "gemini",
      "vercel-gateway",
      "openai-compatible",
    ] as const) {
      expect(checkEmbeddingsProvider(id).ok).toBe(true);
    }
  });
});

describe("requestShape (#266)", () => {
  test("is the provider's row when the model's facts are unknown", () => {
    expect(requestShape({ provider: "openrouter" })).toEqual({
      jsonSchema: false,
      maxTokensField: "max_tokens",
      seed: false,
      temperature: true,
    });
  });

  test("takes the model's own json_schema, seed, temperature and output cap when recorded", () => {
    const facts = {
      supportsJsonSchema: true,
      supportsSeed: true,
      supportsTemperature: false,
      maxOutputTokens: 16384,
    };
    expect(requestShape({ provider: "openrouter", facts })).toEqual({
      jsonSchema: true,
      maxTokensField: "max_tokens",
      seed: true,
      temperature: false,
      maxOutputTokens: 16384,
    });
    expect(requestShape({ provider: "openai", facts: { supportsSeed: false } }).seed).toBe(false);
  });
});

describe("replyCap (A4)", () => {
  const shape = requestShape({ provider: "gemini" });
  test.each([
    [undefined, undefined, 4096],
    [32768, undefined, 32768],
    [32768, 8192, 8192],
    [1024, 8192, 1024],
    [undefined, 2048, 2048],
  ])("asked %p with a model cap of %p sends %p", (asked, cap, sent) => {
    expect(replyCap(asked, { ...shape, ...(cap !== undefined && { maxOutputTokens: cap }) })).toBe(
      sent,
    );
  });
});

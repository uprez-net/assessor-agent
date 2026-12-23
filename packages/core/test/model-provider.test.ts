import { describe, expect, test } from "bun:test";
import * as core from "#src/index.ts";
import {
  ApiKeyEnvVar,
  ApiKeySource,
  ModelEndpoint,
  ModelEndpointUrl,
  ModelName,
  ProviderConfig,
  parsePlainHttpUrl,
} from "#src/schemas/model-provider.ts";

const local = {
  provider: "llama-cpp",
  baseUrl: "http://127.0.0.1:8080/v1",
  model: "qwen3:32b",
  apiKey: { from: "none" },
};
const openai = {
  provider: "openai",
  baseUrl: "https://api.openai.com/v1",
  model: "gpt-4.1-mini",
  apiKey: { from: "env", variable: "OPENAI_API_KEY" },
};

describe("ModelEndpointUrl", () => {
  test.each([
    ["http://127.0.0.1:8080/v1", "http://127.0.0.1:8080/v1"],
    ["HTTPS://API.OpenAI.com/v1", "https://api.openai.com/v1"],
    ["https://api.anthropic.com/v1/", "https://api.anthropic.com/v1/"],
    ["http://[::1]:11434", "http://[::1]:11434/"],
    ["http://0x7f.1:8080/v1", "http://127.0.0.1:8080/v1"],
    ["http://ｌｏｃａｌｈｏｓｔ:11434/v1", "http://localhost:11434/v1"],
    ["https://bücher.example/v1", "https://xn--bcher-kva.example/v1"],
  ])("accepts %p and stores the WHATWG form %p", (input, stored) => {
    expect(ModelEndpointUrl.parse(input)).toBe(stored);
  });

  test.each([
    "",
    "127.0.0.1:8080",
    "/v1",
    "ftp://example.com/v1",
    "file:///etc/passwd",
    "ws://127.0.0.1:8080",
    "https://user:sk-PLANTED@api.openai.com/v1",
    "https://sk-PLANTED@api.openai.com/v1",
    "https://generativelanguage.googleapis.com/v1beta?key=PLANTED",
    "https://api.openai.com/v1#PLANTED",
    "https://api.openai.com/v1?",
    "http://127.0.0.1:99999/",
    `https://example.com/${"a".repeat(2048)}`,
  ])("refuses %p", (input) => {
    expect(ModelEndpointUrl.safeParse(input).success).toBe(false);
  });

  test("parsePlainHttpUrl returns the parsed URL or null", () => {
    expect(parsePlainHttpUrl("https://api.openai.com/v1")?.hostname).toBe("api.openai.com");
    expect(parsePlainHttpUrl("https://a@b.example")).toBeNull();
  });
});

describe("ApiKeySource", () => {
  test.each([
    { from: "none" },
    { from: "keychain" },
    { from: "env", variable: "OPENAI_API_KEY" },
    { from: "env", variable: "_K1" },
    { from: "env", variable: "AAA_KEY" },
    { from: "env", variable: "A_A_KEY" },
  ])("accepts %p", (source) => {
    expect(ApiKeySource.safeParse(source).success).toBe(true);
  });

  test.each([
    { from: "env" },
    { from: "env", variable: "openai_api_key" },
    { from: "env", variable: "1KEY" },
    { from: "env", variable: "MY-KEY" },
    { from: "env", variable: "A B" },
    { from: "env", variable: "X".repeat(129) },
    { from: "env", variable: "AA_" },
    { from: "env", variable: "AA_PASSPHRASE" },
    { from: "env", variable: "AA_LOG_LEVEL" },
    { from: "keychain", entry: "provider/openai" },
    { from: "keychain", key: "sk-PLANTED" },
    { from: "inline", value: "sk-PLANTED" },
    { from: "none", key: "sk-PLANTED" },
  ])("refuses %p, so no key or free-text name can be stored", (source) => {
    expect(ApiKeySource.safeParse(source).success).toBe(false);
  });

  test("ApiKeyEnvVar brands a valid name", () => {
    expect(ApiKeyEnvVar.parse("GEMINI_API_KEY")).toBe(ApiKeyEnvVar.parse("GEMINI_API_KEY"));
  });
});

describe("ModelName", () => {
  test.each([
    "gpt-4.1-mini",
    "qwen3:32b",
    "anthropic/claude-sonnet-4",
    "Qwen/Qwen3-32B-GGUF:Q4_K_M",
    // Vercel AI Gateway ids are creator/model.
    "openai/text-embedding-3-small",
    "anthropic/claude-haiku-4.5",
    "alibaba/qwen3-embedding-0.6b",
  ])("accepts %p", (name) => expect(ModelName.safeParse(name).success).toBe(true));

  test.each(["", " gpt", "gpt 4", "-x", "a\nb", "m".repeat(201)])("refuses %p", (name) => {
    expect(ModelName.safeParse(name).success).toBe(false);
  });
});

describe("ProviderConfig", () => {
  test("pairs a hosted chat model with local embeddings; allowHosted is off by default", () => {
    const config = ProviderConfig.parse({ chat: openai, embeddings: local });
    expect(config.allowHosted).toBe(false);
    expect(config.chat.apiKey).toEqual({
      from: "env",
      variable: ApiKeyEnvVar.parse("OPENAI_API_KEY"),
    });
    expect(
      ProviderConfig.parse({ chat: openai, embeddings: local, allowHosted: true }).allowHosted,
    ).toBe(true);
  });

  test("is strict: an extra field, such as a key, is refused", () => {
    expect(
      ProviderConfig.safeParse({ chat: openai, embeddings: local, apiKey: "sk-PLANTED" }).success,
    ).toBe(false);
    expect(ModelEndpoint.safeParse({ ...openai, key: "sk-PLANTED" }).success).toBe(false);
  });

  test("refuses an unknown provider id and a missing role", () => {
    expect(ModelEndpoint.safeParse({ ...openai, provider: "chatgpt-plus" }).success).toBe(false);
    expect(ProviderConfig.safeParse({ chat: openai }).success).toBe(false);
  });

  test("round-trips through JSON unchanged", () => {
    const config = ProviderConfig.parse({ chat: openai, embeddings: local, allowHosted: true });
    expect(ProviderConfig.parse(JSON.parse(JSON.stringify(config)))).toEqual(config);
  });
});

test("index exports the provider config schemas", () => {
  for (const name of [
    "ProviderConfig",
    "ModelEndpoint",
    "ApiKeySource",
    "ModelRole",
    "parsePlainHttpUrl",
  ]) {
    expect(core).toHaveProperty(name);
  }
});

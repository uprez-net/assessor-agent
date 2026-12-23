import { describe, expect, test } from "bun:test";
import {
  factsOf,
  fitsRole,
  ModelEndpoint,
  ModelInfo,
  ModelKind,
  modelsForRole,
  ROLE_KINDS,
} from "#src/index.ts";

const info = (kind: ModelKind, extra: Record<string, unknown> = {}) =>
  ModelInfo.parse({ id: `m-${kind}`, kind, source: "inferred", ...extra });

describe("ModelInfo", () => {
  test("accepts a full entry and refuses unknown fields or bad limits", () => {
    const full = info("chat", {
      displayName: "Synthetic Chat",
      contextWindow: 128000,
      maxOutputTokens: 8192,
      supportsJsonSchema: true,
      supportsSeed: false,
      supportsTemperature: true,
      loaded: true,
      parameters: "7.6B",
      quantisation: "Q4_K_M",
      sizeBytes: 1,
      released: 1766400000,
    });
    expect(full.contextWindow).toBe(128000);
    expect(ModelInfo.safeParse({ id: "m", kind: "chat", source: "listed", extra: 1 }).success).toBe(
      false,
    );
    expect(
      ModelInfo.safeParse({ id: "m", kind: "chat", source: "listed", contextWindow: 0 }).success,
    ).toBe(false);
    expect(ModelInfo.safeParse({ id: "bad id", kind: "chat", source: "listed" }).success).toBe(
      false,
    );
  });
});

describe("role filters", () => {
  test("chat takes chat and reasoning; embeddings takes embedding only", () => {
    expect(ROLE_KINDS).toEqual({ chat: ["chat", "reasoning"], embeddings: ["embedding"] });
    for (const kind of ModelKind.options) {
      expect(fitsRole({ kind }, "chat")).toBe(kind === "chat" || kind === "reasoning");
      expect(fitsRole({ kind }, "embeddings")).toBe(kind === "embedding");
    }
    const all = ModelKind.options.map((kind) => info(kind));
    expect(modelsForRole(all, "embeddings").map((m) => m.kind)).toEqual(["embedding"]);
  });
});

describe("factsOf", () => {
  test("keeps only the limits and options worth recording with the endpoint", () => {
    expect(factsOf(info("chat", { contextWindow: 1000, loaded: true, parameters: "1B" }))).toEqual({
      contextWindow: 1000,
    });
    expect(factsOf(info("chat"))).toBeUndefined();
  });

  test("an endpoint carries them optionally; an old endpoint without them still parses", () => {
    const endpoint = {
      provider: "vercel-gateway",
      baseUrl: "https://ai-gateway.vercel.sh/v1/",
      model: "openai/gpt-5.5",
      apiKey: { from: "env", variable: "AI_GATEWAY_API_KEY" },
    };
    expect(ModelEndpoint.safeParse(endpoint).success).toBe(true);
    const facts = { maxOutputTokens: 32000, supportsSeed: false };
    expect(ModelEndpoint.parse({ ...endpoint, facts }).facts).toEqual(facts);
    expect(ModelEndpoint.safeParse({ ...endpoint, facts: { other: 1 } }).success).toBe(false);
  });
});

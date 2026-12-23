import { describe, expect, test } from "bun:test";
import fc from "fast-check";
import { catalogueOf, MAX_LISTED_MODELS } from "#src/catalogue/catalogue.ts";
import { kindFromId } from "#src/catalogue/classify.ts";

describe("kindFromId", () => {
  test.each([
    ["gpt-5.5", "chat"],
    ["claude-sonnet-5-5", "chat"],
    ["qwen3:32b", "chat"],
    ["gpt-5", "chat"],
    ["meta-llama/llama-4-maverick", "chat"],
    ["o3", "reasoning"],
    ["openai/o4-mini", "reasoning"],
    ["deepseek-r1:14b", "reasoning"],
    ["qwq:32b", "reasoning"],
    ["text-embedding-3-small", "embedding"],
    ["models/gemini-embedding-001", "embedding"],
    ["qwen3-embedding:0.6b", "embedding"],
    ["bge-small-en-v1.5", "embedding"],
    ["BAAI/bge-m3", "embedding"],
    ["nomic-embed-text", "embedding"],
    ["intfloat/e5-large-v2", "embedding"],
    ["all-minilm:l6-v2", "embedding"],
    ["voyage/voyage-3.5", "embedding"],
    ["cohere/rerank-v3.5", "rerank"],
    ["voyage/rerank-2", "rerank"],
    ["whisper-1", "audio"],
    ["gpt-4o-mini-tts", "audio"],
    ["gemini-2.5-flash-native-audio-latest", "audio"],
    ["dall-e-3", "image"],
    ["imagen-4.0-generate-001", "image"],
    ["llama-guard-4-12b", "moderation"],
    ["omni-moderation-latest", "moderation"],
    ["veo-3.0-generate-001", "image"],
    ["image-team/synthetic-chat", "chat"],
    ["embed-lab/synthetic-chat", "chat"],
  ] as const)("%s is %s", (id, kind) => expect(kindFromId(id)).toBe(kind));
});

describe("catalogueOf", () => {
  test("drops what ModelInfo refuses, keeps each id once, and cuts after sorting", () => {
    const images = Array.from({ length: MAX_LISTED_MODELS }, (_, i) => ({
      id: `image-${i}`,
      kind: "image" as const,
    }));
    const draft = {
      models: [
        ...images,
        { id: "bad name", kind: "chat" as const },
        { id: "chat-a", kind: "chat" as const, released: 10 },
        { id: "chat-a", kind: "chat" as const, released: 99 },
        { id: "embed-a", kind: "embedding" as const, contextWindow: -1 },
        { id: "embed-b", kind: "embedding" as const },
      ],
    };
    const { models } = catalogueOf(draft);
    expect(models).toHaveLength(MAX_LISTED_MODELS + 2);
    expect(models.slice(0, 2).map((m) => [m.id, m.released])).toEqual([
      ["chat-a", 10],
      ["embed-b", undefined],
    ]);
    expect(models.some((m) => m.id === "bad name" || m.id === "embed-a")).toBe(false);
  });

  test("a long chat list is cut without crowding out the embedding models", () => {
    const chats = Array.from({ length: MAX_LISTED_MODELS + 100 }, (_, i) => ({
      id: `chat-${i}`,
      kind: "chat" as const,
    }));
    const { models } = catalogueOf({
      models: [...chats, { id: "embed-a", kind: "embedding" as const }],
    });
    expect(models.filter((m) => m.kind === "chat")).toHaveLength(MAX_LISTED_MODELS);
    expect(models.at(-1)?.id).toBe("embed-a");
  });

  test("a slot count outside the catalogue's range is left out; a valid one is kept", () => {
    const model = { id: "m", kind: "chat" as const };
    expect(catalogueOf({ models: [model], slots: 2048 }).slots).toBeUndefined();
    expect(catalogueOf({ models: [model], slots: 4 }).slots).toBe(4);
  });

  test("names from a provider are made safe to print", () => {
    const { models } = catalogueOf({
      models: [{ id: "m", kind: "chat", displayName: "Evil\u001b[31m\nname‮" }],
    });
    expect(models[0]?.displayName).toBe("Evil [31m name");
  });

  test("never throws on any draft", () => {
    fc.assert(
      fc.property(fc.array(fc.dictionary(fc.string(), fc.jsonValue())), (entries) => {
        const draft = { models: entries.map((e) => ({ kind: "chat" as const, ...e, id: "x" })) };
        expect(catalogueOf(draft).models.length).toBeLessThanOrEqual(1);
      }),
    );
  });
});

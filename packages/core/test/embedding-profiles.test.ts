import { describe, expect, test } from "bun:test";
import { EMBEDDING_PROFILES, EmbeddingProfileId, embeddingProfileFor } from "#src/index.ts";

/** Embedding profiles (#268, decision 0011): each family by its id, the rest generic. */
describe("embeddingProfileFor", () => {
  test.each([
    ["Qwen3-Embedding-0.6B-Q8_0.gguf", "qwen3-embedding"],
    ["qwen/qwen3-embedding-8b", "qwen3-embedding"],
    ["alibaba/qwen3-embedding-4b", "qwen3-embedding"],
    ["bge-small-en-v1.5", "bge-en"],
    ["BAAI/bge-large-en-v1.5", "bge-en"],
    ["bge-m3", "generic"],
    ["nomic-embed-text:latest", "nomic-embed"],
    ["intfloat/multilingual-e5-large", "e5"],
    ["e5-small-v2", "e5"],
    ["intfloat/multilingual-e5-large-instruct", "e5-instruct"],
    ["intfloat/e5-mistral-7b-instruct", "e5-instruct"],
    ["text-embedding-3-small", "openai-text-embedding-3"],
    ["openai/text-embedding-3-large", "openai-text-embedding-3"],
    ["text-embedding-ada-002", "generic"],
    ["gemini-embedding-001", "gemini-embedding"],
    ["google/gemini-embedding-2", "gemini-embedding"],
    ["voyage/voyage-3.5", "generic"],
  ])("%s is %s", (model, id) => expect(embeddingProfileFor(model).id).toBe(id as never));

  test("every profile is keyed by its own id, and only Matryoshka models take dimensions", () => {
    for (const id of EmbeddingProfileId.options) {
      const profile = EMBEDDING_PROFILES[id];
      expect(profile.id).toBe(id);
      if (profile.dimensionsField) expect(profile.matryoshka).toBe(true);
    }
  });

  test("prefixes: bge and Qwen3 instruct the query only; nomic and e5 mark both sides", () => {
    expect(EMBEDDING_PROFILES["bge-en"]).toMatchObject({ documentPrefix: "" });
    expect(EMBEDDING_PROFILES["qwen3-embedding"].queryPrefix).toStartWith("Instruct: ");
    expect(EMBEDDING_PROFILES["nomic-embed"]).toMatchObject({
      queryPrefix: "search_query: ",
      documentPrefix: "search_document: ",
    });
    expect(EMBEDDING_PROFILES.e5).toMatchObject({
      queryPrefix: "query: ",
      documentPrefix: "passage: ",
    });
    expect(EMBEDDING_PROFILES["e5-instruct"]).toMatchObject({ documentPrefix: "" });
    expect(EMBEDDING_PROFILES["e5-instruct"].queryPrefix).toMatch(/^Instruct: .*\nQuery: $/s);
    expect(EMBEDDING_PROFILES.generic).toMatchObject({
      queryPrefix: "",
      documentPrefix: "",
      matryoshka: false,
    });
  });
});

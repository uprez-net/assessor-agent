import { describe, expect, test } from "bun:test";
import { CHUNK_CONTEXT_VERSION } from "@aa/core";
import { errorCode, unwrap } from "@aa/store/testing";
import { embedDocuments, headerFor, INDEX_MISMATCH, sameHeader } from "#src/index.ts";
import { SERVER_MODEL, wordEmbedder } from "./support.ts";

/** The embedding profile in the vector index header (#268, decision 0011). */
describe("the profile in the header", () => {
  test("records the model's profile and the chunk-context version", () => {
    expect(unwrap(headerFor("qwen3-embedding-0.6b", SERVER_MODEL, 1024))).toEqual({
      model: "qwen3-embedding-0.6b",
      serverModel: SERVER_MODEL,
      dimensions: 512,
      quantisation: "int8",
      profile: "qwen3-embedding",
      chunkContext: CHUNK_CONTEXT_VERSION,
    });
    // Not Matryoshka-trained: stored whole.
    expect(unwrap(headerFor("bge-small-en-v1.5", null, 384)).dimensions).toBe(384);
    expect(unwrap(headerFor("text-embedding-ada-002", null, 1536)).dimensions).toBe(1536);
  });

  test("a vector too wide to store whole, of a model that cannot be shortened, is refused", () => {
    const refused = headerFor("synthetic-wide-embed", null, 8192);
    expect(errorCode(refused)).toBe("USER_INVALID_ARGUMENT");
    expect(refused.ok ? "" : refused.error.message).toContain("aa model set embeddings");
  });

  test("an index from before profiles never matches, and is not added to", async () => {
    const current = unwrap(headerFor("synthetic-embed", SERVER_MODEL, 64));
    const { profile: _profile, chunkContext: _context, ...old } = current;
    expect(sameHeader(old, current)).toBe(false);
    expect(sameHeader({ ...current, chunkContext: CHUNK_CONTEXT_VERSION + 1 }, current)).toBe(
      false,
    );
    const { embedder, requests } = wordEmbedder();
    const refused = await embedDocuments(embedder, old, { texts: ["Synthetic text."] });
    expect(refused).toEqual({ ok: false, error: INDEX_MISMATCH });
    expect(requests).toEqual([]);
  });
});

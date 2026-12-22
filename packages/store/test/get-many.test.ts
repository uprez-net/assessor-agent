import { describe, expect, test } from "bun:test";
import { ChunkId } from "@aa/core";
import { CHUNKS_TABLE, EVIDENCE_FILES_TABLE, MAX_GET_MANY } from "#src/index.ts";
import { chunkRecord, evidenceRecord } from "./support/records.ts";
import { errorCode, newStore, unwrap } from "./support/session.ts";

/** One read for a batch of chunks to embed, and the count the progress line counts up to (#269). */
async function withChunks(count: number) {
  const { store } = await newStore();
  const evidence = evidenceRecord();
  unwrap(await store.insert(EVIDENCE_FILES_TABLE, evidence));
  const chunks = Array.from({ length: count }, (_, n) => chunkRecord(evidence.id, `Chunk ${n}.`));
  for (const chunk of chunks) unwrap(await store.insert(CHUNKS_TABLE, chunk));
  return { store, chunks };
}

describe("getMany", () => {
  test("reads the records in the order of the ids asked, leaving out ids with no record", async () => {
    const { store, chunks } = await withChunks(3);
    const [a, b, c] = chunks.map((chunk) => chunk.id) as [ChunkId, ChunkId, ChunkId];
    const read = unwrap(await store.getMany(CHUNKS_TABLE, [c, ChunkId.generate(), a, b]));
    expect(read.map((chunk) => chunk.id)).toEqual([c, a, b]);
    expect(read[0]).toEqual(chunks[2] as (typeof read)[number]);
    expect(unwrap(await store.getMany(CHUNKS_TABLE, []))).toEqual([]);
    unwrap(await store.close());
  });

  test("refuses more than MAX_GET_MANY ids, and an id that is not one", async () => {
    const { store } = await withChunks(0);
    const many = Array.from({ length: MAX_GET_MANY + 1 }, () => ChunkId.generate());
    expect(errorCode(await store.getMany(CHUNKS_TABLE, many))).toBe("USER_INVALID_ARGUMENT");
    expect(errorCode(await store.getMany(CHUNKS_TABLE, ["not an id"]))).toBe(
      "USER_INVALID_ARGUMENT",
    );
    unwrap(await store.close());
  });
});

describe("unembeddedCount", () => {
  test("counts the chunks with no vector yet", async () => {
    const { store } = await withChunks(5);
    expect(unwrap(store.vectorIndex.unembeddedCount())).toBe(5);
    unwrap(await store.close());
  });
});

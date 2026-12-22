import { describe, expect, test } from "bun:test";
import { EvidenceFileId } from "@aa/core";
import { CHUNK_CONTEXTS_TABLE, CHUNKS_TABLE } from "@aa/store";
import { chunkSegments } from "#src/chunk.ts";
import { chunkRows } from "#src/chunk-rows.ts";

/** Quoted email text is chunked apart and marked beside its chunk, never in it (#271). */
describe("chunkRows", () => {
  test("a quoted segment is its own chunk, with a chunk_contexts row naming it", () => {
    const drafts = chunkSegments([
      { text: "From: Ann\nSubject: Re: restore", lineStart: 1, lineEnd: 2, label: "Email" },
      { text: "The restore passed.", lineStart: 4, lineEnd: 4 },
      { text: "> Did it pass?", lineStart: 6, lineEnd: 6, quoted: true },
    ]);
    expect(drafts.map((draft) => [draft.text, draft.quoted])).toEqual([
      ["From: Ann\nSubject: Re: restore\n\nThe restore passed.", undefined],
      ["> Did it pass?", true],
    ]);
    const fileId = EvidenceFileId.generate();
    const rows = chunkRows(fileId, drafts);
    expect(rows.map((row) => row.table)).toEqual([
      CHUNKS_TABLE,
      CHUNKS_TABLE,
      CHUNK_CONTEXTS_TABLE,
    ]);
    const [, quotedChunk, context] = rows;
    expect(context?.record).toEqual({ id: quotedChunk?.record.id, context: "", quoted: true });
    expect(quotedChunk?.record).not.toHaveProperty("quoted");
    expect(quotedChunk?.record).not.toHaveProperty("label");
  });
});

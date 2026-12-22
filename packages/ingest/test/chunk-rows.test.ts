import { describe, expect, test } from "bun:test";
import { EvidenceFileId } from "@aa/core";
import { CHUNKS_TABLE } from "@aa/store";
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
    // Every chunk here has a context (the label is sticky), so each is followed by its row.
    const tables = rows.map((row) => (row.table === CHUNKS_TABLE ? "chunk" : row.table.table));
    expect(tables).toEqual(["chunk", "chunk_contexts", "chunk", "chunk_contexts"]);
    const [own, ownContext, quotedChunk, context] = rows;
    expect(ownContext?.record).toEqual({ id: own?.record.id, context: "Email", quoted: false });
    expect(context?.record).toEqual({ id: quotedChunk?.record.id, context: "Email", quoted: true });
    expect(quotedChunk?.record).not.toHaveProperty("quoted");
    expect(quotedChunk?.record).not.toHaveProperty("label");
  });
});

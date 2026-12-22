import { ChunkId, type EvidenceFileId } from "@aa/core";
import { CHUNK_CONTEXTS_TABLE, CHUNKS_TABLE, type TableRecord, tableRecord } from "@aa/store";
import type { ChunkDraft } from "#src/chunk.ts";

/**
 * The rows of one file's chunks: each chunk, then, when it has a context header or is quoted
 * email text, its `chunk_contexts` row (#271, #272), which names the chunk and so follows it.
 */
export function chunkRows(fileId: EvidenceFileId, drafts: readonly ChunkDraft[]): TableRecord[] {
  return drafts.flatMap(({ quoted, context, ...draft }) => {
    const chunk = { id: ChunkId.generate(), fileId, ...draft };
    const beside =
      quoted === true || context !== ""
        ? [tableRecord(CHUNK_CONTEXTS_TABLE, { id: chunk.id, context, quoted: quoted === true })]
        : [];
    return [tableRecord(CHUNKS_TABLE, chunk), ...beside];
  });
}

import type { Chunk, ChunkId, EvidenceFileId, EvidenceKind, Result } from "@aa/core";
import { ok } from "@aa/core";
import { CHUNKS_TABLE, type EngagementStore } from "@aa/store";

/**
 * What the guards read to check a proposal: the cited chunks, the chunk stored before each in the
 * same file (a planted instruction can run across the boundary, #140), and what kind of evidence
 * each chunk's file is (the evidence register's kind, FR-40), for the evidence-quality caps (FR-23).
 */
export interface GuardEvidence {
  /** The chunk with this id, its text decrypted; null when there is none. */
  chunk(id: ChunkId): Promise<Result<Chunk | null>>;
  /** The chunk of the same file stored just before `chunk`, decrypted; null for the first. */
  before(chunk: Chunk): Promise<Result<Chunk | null>>;
  /** The chunk of the same file stored just after `chunk`, decrypted; null for the last (#273). */
  after(chunk: Chunk): Promise<Result<Chunk | null>>;
  /** The file's kind of evidence, or undefined when the register does not know it (not capped). */
  kindOf(fileId: EvidenceFileId): EvidenceKind | undefined;
}

/** Each file's kind of evidence by its id. */
export type FileKinds = Pick<ReadonlyMap<EvidenceFileId, EvidenceKind>, "get">;

interface Neighbours {
  /** Every chunk there was when these were read. */
  readonly known: ReadonlySet<string>;
  readonly before: Map<string, ChunkId>;
  readonly after: Map<string, ChunkId>;
}

/**
 * The guards' evidence in one unlocked engagement: chunks from its store, kinds as the evidence
 * register gives them. `kinds` is required, so a caller cannot leave the FR-23 caps off by
 * forgetting it; a file the register gives no kind is not capped (decision 0008).
 */
export function storeEvidence(store: EngagementStore, kinds: FileKinds): GuardEvidence {
  let neighbours: Neighbours | null = null;
  /**
   * Each chunk's id to the ids of the chunks before and after it in its file, from clear columns:
   * read once, and again for a chunk an ingest has stored since (#302).
   */
  async function neighbourIds(of: ChunkId): Promise<Result<Neighbours>> {
    if (neighbours?.known.has(of)) return ok(neighbours);
    const rows = await store.listFields(CHUNKS_TABLE, ["id", "fileId"]);
    if (!rows.ok) return rows;
    const last = new Map<string, ChunkId>();
    const known = new Set<string>(rows.value.map(({ id }) => id));
    const found: Neighbours = { known, before: new Map(), after: new Map() };
    for (const { id, fileId } of rows.value) {
      const before = last.get(fileId);
      if (before !== undefined) {
        found.before.set(id, before);
        found.after.set(before, id);
      }
      last.set(fileId, id);
    }
    neighbours = found;
    return ok(found);
  }
  const beside = async (chunk: Chunk, side: "before" | "after") => {
    const ids = await neighbourIds(chunk.id);
    if (!ids.ok) return ids;
    const id = ids.value[side].get(chunk.id);
    return id === undefined ? ok(null) : store.get(CHUNKS_TABLE, id);
  };
  return {
    chunk: (id) => store.get(CHUNKS_TABLE, id),
    before: (chunk) => beside(chunk, "before"),
    after: (chunk) => beside(chunk, "after"),
    kindOf: (fileId) => kinds.get(fileId),
  };
}

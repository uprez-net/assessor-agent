import { type Chunk, type ChunkContext, type ChunkId, ok, type Result } from "@aa/core";
import { CHUNK_CONTEXTS_TABLE, type EngagementStore, MAX_GET_MANY } from "@aa/store";

/** A quoted chunk's score is scaled by this, so a thread's own words rank first (#271). */
export const QUOTED_WEIGHT = 0.5;

/** The context rows of `ids` that have one (#271, #272), by chunk id, in reads of up to 256. */
export async function contextsOf(
  store: EngagementStore,
  ids: readonly ChunkId[],
): Promise<Result<Map<ChunkId, ChunkContext>>> {
  const byId = new Map<ChunkId, ChunkContext>();
  for (let at = 0; at < ids.length; at += MAX_GET_MANY) {
    const rows = await store.getMany(CHUNK_CONTEXTS_TABLE, ids.slice(at, at + MAX_GET_MANY));
    if (!rows.ok) return rows;
    for (const row of rows.value) byId.set(row.id, row);
  }
  return ok(byId);
}

/**
 * `hits` with each chunk's context header attached (#272), and each chunk of text an email quotes
 * from an earlier message scored at `QUOTED_WEIGHT` of its score, then in score order (ties keep
 * their order): a ten-message thread repeats its first message ten times, and the message itself
 * should win (#271).
 */
export async function withContexts<
  H extends {
    readonly chunk: Chunk;
    readonly score: number;
    readonly context?: string | undefined;
  },
>(store: EngagementStore, hits: readonly H[]): Promise<Result<H[]>> {
  const rows = await contextsOf(
    store,
    hits.map((hit) => hit.chunk.id),
  );
  if (!rows.ok) return rows;
  if (rows.value.size === 0) return ok([...hits]);
  return ok(
    hits
      .map((hit) => {
        const row = rows.value.get(hit.chunk.id);
        if (row === undefined) return hit;
        const context = row.context === "" ? {} : { context: row.context };
        const score = row.quoted ? hit.score * QUOTED_WEIGHT : hit.score;
        return { ...hit, ...context, score };
      })
      .sort((a, b) => b.score - a.score),
  );
}

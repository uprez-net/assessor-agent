import { type Chunk, ok, type Result } from "@aa/core";
import { CHUNK_CONTEXTS_TABLE, type EngagementStore } from "@aa/store";

/** A quoted chunk's score is scaled by this, so a thread's own words rank first (#271). */
export const QUOTED_WEIGHT = 0.5;

/**
 * `hits` with each chunk of text an email quotes from an earlier message scored at
 * `QUOTED_WEIGHT` of its score, then in score order (ties keep their order): a ten-message
 * thread repeats its first message ten times, and the message itself should win. One read for
 * every hit's context row.
 */
export async function quotedBelow<H extends { readonly chunk: Chunk; readonly score: number }>(
  store: EngagementStore,
  hits: readonly H[],
): Promise<Result<H[]>> {
  if (hits.length === 0) return ok([]);
  const rows = await store.getMany(
    CHUNK_CONTEXTS_TABLE,
    hits.map((hit) => hit.chunk.id),
  );
  if (!rows.ok) return rows;
  const quoted = new Set(rows.value.filter((row) => row.quoted).map((row) => row.id));
  if (quoted.size === 0) return ok([...hits]);
  return ok(
    hits
      .map((hit) => (quoted.has(hit.chunk.id) ? { ...hit, score: hit.score * QUOTED_WEIGHT } : hit))
      .sort((a, b) => b.score - a.score),
  );
}

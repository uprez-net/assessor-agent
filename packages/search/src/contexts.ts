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

/** A score as it ranks: scaled by `QUOTED_WEIGHT` when its chunk is text an email quotes. */
export const weightedScore = (
  score: number,
  row: Pick<ChunkContext, "quoted"> | null | undefined,
) => (row?.quoted === true ? score * QUOTED_WEIGHT : score);

/**
 * True once no candidate ranked after one of raw score `next` can enter the top `limit`, given
 * the weighted scores of the candidates so far: a weight only lowers a score, so a later
 * candidate scores at most `next`, and a tie keeps the earlier one first.
 */
export function topSettled(weighted: readonly number[], limit: number, next: number): boolean {
  if (weighted.length < limit) return false;
  const kept = [...weighted].sort((a, b) => b - a)[limit - 1] as number;
  return next <= kept;
}

/** `hit` with its chunk's context header attached and its score weighted (#271, #272). */
export function withContext<
  H extends { readonly score: number; readonly context?: string | undefined },
>(hit: H, row: ChunkContext | undefined): H {
  if (row === undefined) return hit;
  const context = row.context === "" ? {} : { context: row.context };
  return { ...hit, ...context, score: weightedScore(hit.score, row) };
}

/**
 * `hits` with each chunk's context header attached (#272), and each chunk of text an email quotes
 * from an earlier message scored at `QUOTED_WEIGHT` of its score, then in score order (ties keep
 * their order): a ten-message thread repeats its first message ten times, and the message itself
 * should win (#271). A caller that keeps only the top hits weighs every candidate first and cuts
 * after, so a quoted chunk never takes a place an own-text chunk would hold.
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
      .map((hit) => withContext(hit, rows.value.get(hit.chunk.id)))
      .sort((a, b) => b.score - a.score),
  );
}

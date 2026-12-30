import { type IngestReport, isSecurity, ok, type Result } from "@aa/core";
import { syncVectorIndex } from "@aa/search";
import type { SyncOptions } from "@aa/vector";
import type { OpenEngagement } from "#src/engagement/session.ts";
import type { ModelClientDeps } from "#src/model/client.ts";
import { searchEmbedding } from "#src/model/embeddings.ts";

/** What embedding at ingest adds to its report: the count, and why it fell short, if it did. */
export type EmbedFields = Pick<IngestReport, "embedded" | "notEmbedded">;

/**
 * The report's note for a run stopped before embedding was done: `stopped` while chunks are still
 * to embed, nothing when the last wave had embedded them all.
 */
export function stoppedEmbedding(opened: OpenEngagement): Result<EmbedFields> {
  const left = opened.store.vectorIndex.unembeddedCount();
  if (!left.ok) return left;
  return ok(left.value > 0 ? { notEmbedded: "stopped" } : {});
}

/**
 * Embeds the chunks not yet in the vector index with the configured embeddings model (`aa ingest`
 * and its TUI and desktop actions, #269), up to `--parallel` batches at once, reporting progress;
 * once `options.signal` is aborted the calls in hand end and none starts, and the report says `stopped` if chunks
 * are left. The evidence is already stored and stays
 * stored whatever happens here. A missing model, an unreachable one, an index of another model or
 * any other ordinary error is said in the report, and the next search embeds what is missing. A
 * security refusal (`SECURITY_*`, such as an endpoint the allow-list refuses) is returned as the
 * error, so the ingest exits 2 as a search would.
 */
export async function embedChunks(
  opened: OpenEngagement,
  deps: ModelClientDeps,
  skip: boolean,
  options: SyncOptions,
): Promise<Result<EmbedFields>> {
  const embedding = await searchEmbedding(opened, skip, deps);
  if (!embedding.ok) {
    return isSecurity(embedding.error) ? embedding : ok({ notEmbedded: embedding.error.code });
  }
  if ("reason" in embedding.value) return ok({ notEmbedded: embedding.value.reason });
  const { embedder, model } = embedding.value;
  const done = await syncVectorIndex(opened.store, opened.session, embedder, model, options);
  if (!done.ok) return isSecurity(done.error) ? done : ok({ notEmbedded: done.error.code });
  const { embedded, keywordOnly } = done.value;
  if (keywordOnly !== undefined) return ok({ embedded, notEmbedded: keywordOnly });
  if (options.signal?.aborted !== true) return ok({ embedded });
  const stopped = stoppedEmbedding(opened);
  return stopped.ok ? ok({ embedded, ...stopped.value }) : stopped;
}

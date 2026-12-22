import type { IngestReport } from "@aa/core";
import { syncVectorIndex } from "@aa/search";
import type { SyncOptions } from "@aa/vector";
import type { OpenEngagement } from "#src/engagement/session.ts";
import type { ModelClientDeps } from "#src/model/client.ts";
import { searchEmbedding } from "#src/model/embeddings.ts";

/** What embedding at ingest adds to its report: the count, and why it fell short, if it did. */
export type EmbedFields = Pick<IngestReport, "embedded" | "notEmbedded">;

/**
 * Embeds the chunks not yet in the vector index with the configured embeddings model (`aa ingest`
 * and its TUI and desktop actions, #269), up to `--parallel` batches at once, reporting progress.
 * Never fails the ingest: the evidence is stored whatever happens here, so a missing model, an
 * unreachable one, an index of another model or any other error is said in the report, and the
 * next search embeds what is missing.
 */
export async function embedChunks(
  opened: OpenEngagement,
  deps: ModelClientDeps,
  skip: boolean,
  options: SyncOptions,
): Promise<EmbedFields> {
  const embedding = await searchEmbedding(opened, skip, deps);
  if (!embedding.ok) return { notEmbedded: embedding.error.code };
  if ("reason" in embedding.value) return { notEmbedded: embedding.value.reason };
  const { embedder, model } = embedding.value;
  const done = await syncVectorIndex(opened.store, opened.session, embedder, model, options);
  if (!done.ok) return { notEmbedded: done.error.code };
  const { embedded, keywordOnly } = done.value;
  return { embedded, ...(keywordOnly !== undefined && { notEmbedded: keywordOnly }) };
}

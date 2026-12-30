import { ok, type Result, type SearchReport } from "@aa/core";
import {
  type KeywordQuery,
  openKeywordIndex,
  prepareVectorLeg,
  searchHit,
  searchLegs,
  type VectorLeg,
} from "@aa/search";
import { EVIDENCE_FILES_TABLE } from "@aa/store";
import type { OpenEngagement } from "#src/engagement/session.ts";
import type { ModelClientDeps } from "#src/model/client.ts";
import { searchEmbedding } from "#src/model/embeddings.ts";

export interface SearchRequest {
  readonly query: KeywordQuery;
  /** What the assessor typed, embedded for the vector leg. */
  readonly text: string;
  readonly limit: number;
  readonly any: boolean;
  /** `--keyword-only`. */
  readonly keywordOnly: boolean;
}

/** The vector leg, or why there is none (`searchEmbedding`, then what `prepareVectorLeg` found). */
async function vectorLeg(
  opened: OpenEngagement,
  request: SearchRequest,
  deps: ModelClientDeps,
): Promise<Result<VectorLeg>> {
  const embedding = await searchEmbedding(opened, request.keywordOnly, deps);
  if (!embedding.ok) return embedding;
  if ("reason" in embedding.value) {
    return ok({ ready: false, reason: embedding.value.reason, embedded: 0 });
  }
  const { embedder, model } = embedding.value;
  return prepareVectorLeg(opened.store, opened.session, embedder, model, request.text);
}

/**
 * Indexes what was ingested since the last search (blinded tokens, and vectors when the vector
 * leg runs), searches, and records `search.ran` (counts only). The file paths shown come from the
 * evidence file rows: only their paths are decrypted.
 */
export async function runSearch(
  opened: OpenEngagement,
  request: SearchRequest,
  deps: ModelClientDeps,
): Promise<Result<SearchReport>> {
  const { store, session, log } = opened;
  const keyword = await openKeywordIndex(store, session);
  if (!keyword.ok) return keyword;
  const indexed = await keyword.value.sync();
  if (!indexed.ok) return indexed;
  const prepared = await vectorLeg(opened, request, deps);
  if (!prepared.ok) return prepared;
  const match = request.any ? "any" : "all";
  const options = { limit: request.limit, match } as const;
  const found = await searchLegs(store, keyword.value, prepared.value, request.query, options);
  if (!found.ok) return found;
  const { hits, leg } = found.value;
  const files = await store.listFields(EVIDENCE_FILES_TABLE, ["id", "originalPath"]);
  if (!files.ok) return files;
  const paths = new Map(files.value.map((file) => [file.id, file.originalPath]));
  const report: SearchReport = {
    engagementId: store.engagementId,
    mode: leg.ready ? "hybrid" : "keyword",
    ...(!leg.ready && { keywordOnly: leg.reason }),
    backend: keyword.value.backend,
    match,
    indexed: indexed.value,
    embedded: leg.embedded,
    hits: hits.map((hit) => searchHit(hit, paths.get(hit.chunk.fileId) ?? "?")),
  };
  const { engagementId: _id, hits: shown, ...counts } = report;
  const audited = await log.append("assessor", {
    action: "search.ran",
    payload: { ...counts, hits: shown.length },
  });
  return audited.ok ? ok(report) : audited;
}

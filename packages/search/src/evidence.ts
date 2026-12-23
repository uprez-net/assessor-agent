import { type Embedder, type KeywordOnlyReason, type ModelName, ok, type Result } from "@aa/core";
import type { EngagementSession } from "@aa/crypto";
import type { EngagementStore } from "@aa/store";
import { hybridSearch } from "#src/hybrid.ts";
import type { KeywordHit, KeywordIndex } from "#src/keyword-index.ts";
import { anyWordQuery, identifierQueries } from "#src/query.ts";
import { prepareVectorLeg } from "#src/vector-leg.ts";

/** The embedding model for the vector leg and its configured name. */
export interface EvidenceEmbedding {
  readonly embedder: Embedder;
  readonly model: ModelName;
}

/** The best `limit` evidence chunks for `text`, any of its words. */
export type SearchEvidence = (
  text: string,
  limit: number,
  options?: { readonly prioritizeIdentifiers: true },
) => Promise<Result<KeywordHit[]>>;

async function exactHits(
  keyword: KeywordIndex,
  text: string,
  limit: number,
): Promise<Result<KeywordHit[]>> {
  const ranked: KeywordHit[][] = [];
  for (const query of identifierQueries(text, limit)) {
    const hits = await keyword.search(query, { limit });
    if (!hits.ok) return hits;
    ranked.push(hits.value);
  }
  const unique = new Map<string, KeywordHit>();
  for (let rank = 0; rank < limit && unique.size < limit; rank++) {
    for (const hits of ranked) {
      const hit = hits[rank];
      if (hit !== undefined && !unique.has(hit.chunk.id)) unique.set(hit.chunk.id, hit);
      if (unique.size === limit) break;
    }
  }
  return ok([...unique.values()]);
}

/**
 * Evidence search for text that is not a typed query (a control's statement, the agent's own
 * search, an evaluation topic): any of the text's words, hybrid when `embedding` is given and
 * the vector leg is ready, otherwise the keyword leg alone, said to `onKeywordOnly` with why
 * (#269). Text with no words finds nothing.
 * The caller syncs the keyword index first; the vector leg syncs itself.
 */
export const evidenceSearch =
  (
    store: EngagementStore,
    session: EngagementSession,
    keyword: KeywordIndex,
    embedding: EvidenceEmbedding | null,
    onKeywordOnly?: (reason: KeywordOnlyReason) => void,
  ): SearchEvidence =>
  async (text, limit, settings) => {
    const query = anyWordQuery(text);
    if (query.terms.length === 0) return ok([]);
    const exact = settings?.prioritizeIdentifiers ? await exactHits(keyword, text, limit) : ok([]);
    if (!exact.ok || (exact.value.length > 0 && exact.value.length === limit)) return exact;
    const options = { limit, match: "any" } as const;
    const leg =
      embedding === null
        ? null
        : await prepareVectorLeg(store, session, embedding.embedder, embedding.model, text);
    if (leg !== null && !leg.ok) return leg;
    if (leg !== null && !leg.value.ready) onKeywordOnly?.(leg.value.reason);
    const broad = await (leg?.value.ready
      ? hybridSearch(store, keyword, leg.value, query, options)
      : keyword.search(query, options));
    if (!broad.ok || exact.value.length === 0) return broad;
    const exactIds = new Set(exact.value.map(({ chunk }) => chunk.id));
    return ok(
      [...exact.value, ...broad.value.filter(({ chunk }) => !exactIds.has(chunk.id))].slice(
        0,
        limit,
      ),
    );
  };

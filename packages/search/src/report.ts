import { evidenceLocation, MAX_MORE_EXCERPTS, type SearchHit, type TextSpan } from "@aa/core";
import { EXCERPT_CONTEXT, excerptOf } from "#src/excerpt.ts";
import type { KeywordHit } from "#src/keyword-index.ts";

/**
 * A hit as `aa search` reports it (`SearchHit` in core): where the chunk came from, given the
 * stored path of its evidence file, its score and spans, an excerpt around the first span, and
 * excerpts around later spans too far from the ones shown to be in their excerpts (#127).
 */

/** Later spans that no excerpt shown so far reaches, a few at most. */
function laterSpans(spans: readonly TextSpan[]): TextSpan[] {
  const shown: TextSpan[] = [];
  let reach = (spans[0]?.end ?? 0) + EXCERPT_CONTEXT;
  for (const span of spans.slice(1)) {
    if (shown.length === MAX_MORE_EXCERPTS) break;
    if (span.start - EXCERPT_CONTEXT <= reach) continue;
    shown.push(span);
    reach = span.end + EXCERPT_CONTEXT;
  }
  return shown;
}

export function searchHit(hit: KeywordHit, path: string): SearchHit {
  const { chunk, score, spans } = hit;
  return {
    chunkId: chunk.id,
    fileId: chunk.fileId,
    ...evidenceLocation(path, chunk),
    score,
    spans: [...spans],
    excerpt: excerptOf(chunk.text, spans[0]),
    ...moreExcerpts(chunk.text, spans),
  };
}

function moreExcerpts(text: string, spans: readonly TextSpan[]): { moreExcerpts?: string[] } {
  const later = laterSpans(spans);
  return later.length === 0 ? {} : { moreExcerpts: later.map((span) => excerptOf(text, span)) };
}

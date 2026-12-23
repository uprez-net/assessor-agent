import type { SearchMatch, TextSpan } from "@aa/core";
import type { KeywordQuery } from "#src/query.ts";
import { type Token, tokenise } from "#src/tokenise.ts";

/** Where a query matched one chunk's text, and whether the chunk is a hit. */
export interface TextMatch {
  /** The matched terms and phrases, in text order, overlapping spans merged. */
  readonly spans: TextSpan[];
  /** `all`: every term and phrase was found; `any`: at least one was. */
  readonly hit: boolean;
}

/** Whether `phrase` starts at token `at`. */
const phraseAt = (tokens: readonly Token[], at: number, phrase: readonly string[]) =>
  phrase.every((text, offset) => tokens[at + offset]?.text === text);

/** Sorts spans and merges those that overlap or touch. */
function merged(spans: TextSpan[]): TextSpan[] {
  const sorted = spans.sort((a, b) => a.start - b.start || a.end - b.end);
  const out: TextSpan[] = [];
  for (const span of sorted) {
    const last = out.at(-1);
    if (last !== undefined && span.start <= last.end) {
      out[out.length - 1] = { start: last.start, end: Math.max(last.end, span.end) };
    } else {
      out.push(span);
    }
  }
  return out;
}

/** The terms and phrases of `query` in `tokens`, and where each was found. */
function findIn(tokens: readonly Token[], query: KeywordQuery, found: Set<string>): TextSpan[] {
  const terms = new Set(query.terms);
  const spans: TextSpan[] = [];
  for (const [at, token] of tokens.entries()) {
    if (terms.has(token.text)) {
      found.add(token.text);
      spans.push({ start: token.start, end: token.end });
    }
    for (const phrase of query.phrases) {
      if (!phraseAt(tokens, at, phrase)) continue;
      found.add(phrase.join(" "));
      const last = tokens[at + phrase.length - 1] as Token;
      spans.push({ start: token.start, end: last.end });
    }
  }
  return spans;
}

/**
 * Finds the query's terms and phrases in `text` with the tokeniser that indexed it, so the spans
 * are exact positions in the stored chunk text (the keyword index itself keeps no positions).
 * Words of the chunk's context header (#272), which the index also holds, count toward a hit but
 * give no span: a span is always in the text quotes are checked against.
 */
export function matchText(
  text: string,
  query: KeywordQuery,
  match: SearchMatch,
  context?: string,
): TextMatch {
  const found = new Set<string>();
  const spans = findIn(tokenise(text), query, found);
  if (context !== undefined && context !== "") findIn(tokenise(context), query, found);
  const units = query.terms.length + query.phrases.length;
  const hit = match === "all" ? found.size === units : found.size > 0;
  return { spans: merged(spans), hit };
}

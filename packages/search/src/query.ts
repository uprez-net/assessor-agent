import { aaError, err, ok, type Result } from "@aa/core";
import { MAX_QUERY_TOKENS } from "@aa/store";
import { tokenise } from "#src/tokenise.ts";

/**
 * A parsed keyword query: single-token terms, and phrases whose tokens must be next to each other
 * in that order. Every token is in its normal form (`tokenise`).
 */
export interface KeywordQuery {
  readonly terms: readonly string[];
  readonly phrases: readonly (readonly string[])[];
}

/** `ISM 1173` as typed: the id `ISM-1173`, as the tokeniser reads it in the evidence (#127). */
const SPACED_ISM_ID = /\bISM\s+(\d{4})(?!\p{N})/giu;
const IDENTIFIER =
  /(?<![\p{L}\p{N}\p{Pd}−])[\p{L}\p{N}]+(?:[\p{Pd}−][\p{L}\p{N}]+)+(?![\p{L}\p{N}\p{Pd}−])|\bISM\d{4}\b/giu;

/** Text in straight or curly double quotes is a phrase. */
const QUOTED = /["“”]([^"“”]*)["“”]?/g;

const NO_WORDS = aaError("USER_INVALID_ARGUMENT", "The search query has no words to search for");
const TOO_MANY = aaError(
  "USER_INVALID_ARGUMENT",
  `A search query may have at most ${MAX_QUERY_TOKENS} different words`,
);

/**
 * `text`'s distinct words as terms, for an any-word query, at most `MAX_QUERY_TOKENS` of them:
 * for text that is not what the assessor typed (a control's statement), so quotes mean nothing
 * and a long text still makes a query. Empty when `text` has no words.
 */
export function anyWordQuery(text: string): KeywordQuery {
  const terms = [...new Set(tokenise(text).map((token) => token.text))];
  return { terms: terms.slice(0, MAX_QUERY_TOKENS), phrases: [] };
}

/** Every distinct token the query needs from the index: its terms and its phrases' tokens. */
export const queryTokens = (query: KeywordQuery): string[] => [
  ...new Set([...query.terms, ...query.phrases.flat()]),
];

/**
 * Parses what the assessor typed. Quoted text is a phrase; outside quotes, each word separated by
 * spaces is a term, or a phrase when the tokeniser splits it (`AES-256`, `multi-factor`, `don't`),
 * so it matches only where its parts are together. `ISM-1234`, dotted acronyms and version
 * numbers are single terms, and `ISM 1173` with a space is the id too. An unclosed quote runs to
 * the end of the query.
 */
export function parseQuery(input: string): Result<KeywordQuery> {
  const terms = new Set<string>();
  const phrases = new Map<string, string[]>();
  const add = (text: string) => {
    const tokens = tokenise(text).map((token) => token.text);
    if (tokens.length === 1) terms.add(tokens[0] as string);
    else if (tokens.length > 1) phrases.set(tokens.join(" "), tokens);
  };
  const unquoted = input
    .replace(SPACED_ISM_ID, "ISM-$1")
    .replace(QUOTED, (_quoted, inner: string) => {
      add(inner);
      return " ";
    });
  for (const word of unquoted.split(/\s+/u)) add(word);
  const query = { terms: [...terms], phrases: [...phrases.values()] };
  const tokens = queryTokens(query).length;
  if (tokens === 0) return err(NO_WORDS);
  return tokens > MAX_QUERY_TOKENS ? err(TOO_MANY) : ok(query);
}

/** Identifier-like words use the same phrase semantics as a typed search. */
export function identifierQueries(text: string, limit: number): KeywordQuery[] {
  const queries = new Map<string, KeywordQuery>();
  const normalised = text.normalize("NFKC").replace(SPACED_ISM_ID, "ISM-$1");
  for (const [word] of normalised.matchAll(IDENTIFIER)) {
    if (!/\p{L}/u.test(word) || !/\p{N}/u.test(word)) continue;
    const parsed = parseQuery(word);
    if (!parsed.ok) continue;
    queries.set(JSON.stringify(parsed.value), parsed.value);
    if (queries.size === limit) break;
  }
  return [...queries.values()];
}

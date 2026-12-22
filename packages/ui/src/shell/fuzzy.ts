/**
 * Fuzzy matching for the command palette, the slash-command list and filtered dropdowns (P12):
 * every character of the query must appear in order; matches at the start, at word starts and in
 * runs score higher, so "rfa" finds "RFI: add a request" before "Rules: ... file a".
 */

import type { FieldChoice } from "@aa/core";

/** What a filter over a choice matches, in the terminal and the app alike: label, badges, hint. */
export const choiceText = (choice: FieldChoice): string =>
  [choice.label, ...(choice.badges ?? []), choice.hint ?? ""].join(" ");

/** A match: its score (higher is better) and the matched positions, for highlighting. */
export interface FuzzyMatch {
  readonly score: number;
  readonly positions: readonly number[];
}

const isWordStart = (text: string, i: number): boolean => {
  if (i === 0) return true;
  const prev = text[i - 1] ?? "";
  return /[\s\-_/:.([]/.test(prev);
};

/** How well `query` matches `text`, case-insensitively; null when it does not. */
export function fuzzyMatch(query: string, text: string): FuzzyMatch | null {
  const q = query.trim().toLowerCase();
  if (q === "") return { score: 0, positions: [] };
  const t = text.toLowerCase();
  const positions: number[] = [];
  let score = 0;
  let from = 0;
  let previous = -2;
  for (const char of q) {
    if (char === " ") continue;
    // Prefer the next word start that has this character; else its next place at all.
    let found = -1;
    for (let i = from; i < t.length; i++) {
      if (t[i] === char && isWordStart(text, i)) {
        found = i;
        break;
      }
    }
    const plain = t.indexOf(char, from);
    if (found === -1 || (plain !== -1 && plain === previous + 1)) found = plain;
    if (found === -1) return null;
    score += 1;
    if (found === previous + 1) score += 4;
    if (isWordStart(text, found)) score += 6;
    if (found === 0) score += 4;
    score -= Math.min(3, (found - previous - 1) * 0.05);
    positions.push(found);
    previous = found;
    from = found + 1;
  }
  // Shorter texts win ties: "Search" before "Search memory".
  return { score: score - text.length * 0.01, positions };
}

/**
 * `items` ranked by how well `query` matches the text `textOf` gives (best first); with an empty
 * query, all of them in their own order.
 */
export function fuzzyFilter<T>(
  items: readonly T[],
  query: string,
  textOf: (item: T) => string,
): T[] {
  if (query.trim() === "") return [...items];
  return items
    .map((item, index) => ({ item, index, match: fuzzyMatch(query, textOf(item)) }))
    .filter((entry) => entry.match !== null)
    .sort((a, b) => (b.match?.score ?? 0) - (a.match?.score ?? 0) || a.index - b.index)
    .map((entry) => entry.item);
}

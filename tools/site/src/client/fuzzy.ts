/**
 * The site's search: words in any order, unfinished words, other endings and typing mistakes. It
 * runs in the visitor's browser (src/build.ts turns it into assets/fuzzy.js), so it imports
 * nothing and knows nothing of the page.
 */

/** One section of a page: its address, the page's title, the section's heading and its text. */
export interface SearchEntry {
  readonly u: string;
  readonly p: string;
  readonly h: string;
  readonly t: string;
}

export interface Found {
  readonly entry: SearchEntry;
  /** The words of the entry that answered the question, as `wordsOf` gives them. */
  readonly words: ReadonlySet<string>;
}

/** Words that say nothing about the subject, left out unless they are all there is. */
const FILLER = new Set(
  "a an and are as at be by can do does for from how i in is it me my of on or the this to what when where which why with you your".split(
    " ",
  ),
);

/** Words people bring from elsewhere, and the docs' own word for the same thing. */
const SAME: Readonly<Record<string, readonly string[]>> = {
  password: ["passphrase"],
  forgot: ["forget", "lost", "recovery"],
  login: ["unlock"],
  osx: ["macos"],
  upgrade: ["update", "updating"],
  delete: ["erase", "destroy", "remove", "removing"],
  uninstall: ["remove", "removing"],
  error: ["wrong", "troubleshooting"],
};

/** How much a match counts for, by how it was made. */
const QUALITY = {
  exact: 1,
  start: 0.85,
  ending: 0.8,
  same: 0.7,
  inside: 0.55,
  typo: 0.5,
  typoStart: 0.35,
};

/** How much a match counts for, by where it is. */
const WEIGHT = { heading: 8, page: 5, text: 1.5 };

/** What can follow a word and leave it the same word: `seals`, `sealed`, `sealing`. */
const ENDING = /^(?:e?s|e?d|e?rs?|ings?)$/;

const plain = (text: string): string => text.normalize("NFD").replace(/\p{M}/gu, "").toLowerCase();

/** A word, or words tied by a hyphen or an apostrophe. */
const TOKEN = /[\p{L}\p{N}]+(?:[-'’][\p{L}\p{N}]+)*/gu;

/** The words in one token: `Air-gapped` is found as `air`, `gapped` and `airgapped`. */
function partsOf(token: string): string[] {
  const parts = plain(token).split(/[^\p{L}\p{N}]+/u);
  return parts.length === 1 ? parts : [...parts, parts.join("")];
}

export const wordsOf = (text: string): string[] => (text.match(TOKEN) ?? []).flatMap(partsOf);

/** How many mistakes a word of this length may have and still be taken for another. */
const allowed = (length: number): number => (length < 4 ? 0 : length < 8 ? 1 : 2);

/**
 * The fewest single mistakes (a letter added, missing, wrong or swapped with its neighbour) from
 * `typed` to `word`, and to the start of `word` nearest to it, each `most + 1` when it is more.
 */
export function mistakes(
  typed: string,
  word: string,
  most: number,
): { readonly whole: number; readonly start: number } {
  const over = most + 1;
  let before: number[] = [];
  let last = Array.from({ length: word.length + 1 }, (_, at) => at);
  for (let i = 1; i <= typed.length; i += 1) {
    const row = [i];
    for (let j = 1; j <= word.length; j += 1) {
      const same = typed[i - 1] === word[j - 1];
      let best = Math.min(
        (last[j] ?? over) + 1,
        (row[j - 1] ?? over) + 1,
        (last[j - 1] ?? over) + (same ? 0 : 1),
      );
      const swapped = typed[i - 1] === word[j - 2] && typed[i - 2] === word[j - 1];
      if (i > 1 && j > 1 && swapped) best = Math.min(best, (before[j - 2] ?? over) + 1);
      row.push(best);
    }
    if (Math.min(...row) > most) return { whole: over, start: over };
    before = last;
    last = row;
  }
  return { whole: Math.min(last.at(-1) ?? over, over), start: Math.min(...last, over) };
}

/** How well `word` answers what was typed, from 0 (not at all) to 1 (the same word). */
export function likeness(typed: string, word: string): number {
  if (typed === word) return QUALITY.exact;
  if (word.startsWith(typed)) return QUALITY.start;
  if (word.length > 3 && typed.startsWith(word) && ENDING.test(typed.slice(word.length))) {
    return QUALITY.ending;
  }
  if (SAME[typed]?.includes(word)) return QUALITY.same;
  if (typed.length > 2 && word.includes(typed)) return QUALITY.inside;
  const most = allowed(typed.length);
  // A number is right or it is another number: ISM-0974 is not ISM-0947.
  if (most === 0 || /\d/.test(typed) || word.length < typed.length - most) return 0;
  const { whole, start } = mistakes(typed, word, most);
  if (whole <= most) return QUALITY.typo / whole ** 0.5;
  return typed.length > 4 && start <= 1 ? QUALITY.typoStart : 0;
}

/** What one typed word can stand for: each word of the docs that answers it, and how well. */
type Answers = ReadonlyMap<string, number>;

interface Indexed {
  readonly entry: SearchEntry;
  readonly page: ReadonlySet<string>;
  readonly heading: ReadonlySet<string>;
  readonly text: ReadonlySet<string>;
  /** The heading and the text as one line of plain words, to find a whole phrase in. */
  readonly line: string;
}

/** The best answer among a field's words, noted in `words` if there is one. */
function bestIn(field: ReadonlySet<string>, answers: Answers, words: Set<string>): number {
  let best = 0;
  for (const word of field) {
    const quality = answers.get(word);
    if (quality === undefined) continue;
    words.add(word);
    best = Math.max(best, quality);
  }
  return best;
}

/** How well a section answers one typed word, wherever in it the word is. */
const scoreOf = (section: Indexed, answers: Answers, words: Set<string>): number =>
  WEIGHT.heading * bestIn(section.heading, answers, words) +
  WEIGHT.page * bestIn(section.page, answers, words) +
  WEIGHT.text * bestIn(section.text, answers, words);

/**
 * A search over the entries, which are in the menu's order: guides first, so of two equal answers
 * the earlier one wins. Every word typed must be answered; when no section answers them all, the
 * sections that answer the most are given.
 */
export function createSearch(entries: readonly SearchEntry[]): (query: string) => Found[] {
  const sections: Indexed[] = entries.map((entry) => ({
    entry,
    page: new Set(wordsOf(entry.p)),
    heading: new Set(wordsOf(entry.h)),
    text: new Set(wordsOf(entry.t)),
    line: wordsOf(`${entry.h} ${entry.t}`).join(" "),
  }));
  const vocabulary = new Set(
    sections.flatMap(({ page, heading, text }) => [...page, ...heading, ...text]),
  );
  const known = new Map<string, Answers>();
  const answersTo = (typed: string): Answers => {
    const before = known.get(typed);
    if (before !== undefined) return before;
    const answers = new Map<string, number>();
    for (const word of vocabulary) {
      const quality = likeness(typed, word);
      if (quality > 0) answers.set(word, quality);
    }
    known.set(typed, answers);
    return answers;
  };

  /** "highcontrast", which answers nothing, as the two words of the docs it is made of. */
  const asWritten = (word: string): string[] => {
    if (answersTo(word).size > 0) return [word];
    for (let at = 3; at <= word.length - 3; at += 1) {
      const halves = [word.slice(0, at), word.slice(at)];
      if (halves.every((half) => vocabulary.has(half))) return halves;
    }
    return [word];
  };

  return (query) => {
    const all = (query.match(TOKEN) ?? []).map((token) => partsOf(token).at(-1) ?? "");
    const telling = all.filter((word) => !FILLER.has(word));
    const typed = (telling.length > 0 ? telling : all).flatMap(asWritten);
    if (typed.length === 0) return [];
    const single = typed.map(answersTo);
    // "key chain" for keychain: two typed words may be one of the docs'.
    const joined = typed.slice(1).map((word, at) => answersTo(`${typed[at]}${word}`));
    const phrase = typed.join(" ");

    const scored = sections.flatMap((section, at) => {
      const words = new Set<string>();
      const scores = single.map((answers) => scoreOf(section, answers, words));
      joined.forEach((answers, first) => {
        const score = scoreOf(section, answers, words);
        for (const place of [first, first + 1]) scores[place] = Math.max(scores[place] ?? 0, score);
      });
      const answered = scores.filter((score) => score > 0).length;
      if (answered === 0) return [];
      const sum = scores.reduce((total, score) => total + score, 0);
      const inFull = typed.length > 1 && section.line.includes(phrase) ? 4 : 0;
      // A heading that is little more than what was typed is most likely the place.
      const close =
        bestIn(section.heading, single[0] ?? new Map(), words) / (section.heading.size + 1);
      const order = 1 - (0.5 * at) / sections.length;
      return [{ entry: section.entry, words, answered, score: (sum + inFull + 4 * close) * order }];
    });
    const most = Math.max(0, ...scored.map(({ answered }) => answered));
    return scored.filter(({ answered }) => answered === most).sort((a, b) => b.score - a.score);
  };
}

/** A stretch of text, and whether it is one of the words that were found. */
export interface Piece {
  readonly text: string;
  readonly hit: boolean;
}

/** `text` in pieces, with each found word a piece of its own. */
export function pieces(text: string, words: ReadonlySet<string>): Piece[] {
  const out: Piece[] = [];
  let from = 0;
  for (const match of text.matchAll(TOKEN)) {
    if (!partsOf(match[0]).some((part) => words.has(part))) continue;
    if (match.index > from) out.push({ text: text.slice(from, match.index), hit: false });
    out.push({ text: match[0], hit: true });
    from = match.index + match[0].length;
  }
  if (from < text.length) out.push({ text: text.slice(from), hit: false });
  return out;
}

const EXCERPT = 170;

/** The part of a section's text with the most found words in it, cut at the ends of words. */
export function excerpt(text: string, words: ReadonlySet<string>): string {
  if (text.length <= EXCERPT) return text;
  const hits = [...text.matchAll(TOKEN)]
    .filter((match) => partsOf(match[0]).some((part) => words.has(part)))
    .map((match) => match.index);
  let start = 0;
  let most = 0;
  for (const hit of hits) {
    const within = hits.filter((other) => other >= hit && other < hit + EXCERPT - 40).length;
    if (within > most) [start, most] = [hit, within];
  }
  const from = start < 40 ? 0 : text.indexOf(" ", start - 40) + 1;
  const space = text.lastIndexOf(" ", from + EXCERPT);
  const to = from + EXCERPT >= text.length ? text.length : space > from ? space : from + EXCERPT;
  return `${from > 0 ? "… " : ""}${text.slice(from, to)}${to < text.length ? " …" : ""}`;
}

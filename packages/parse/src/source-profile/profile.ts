import type { MediaType, ParsedSegment } from "@aa/core";
import { splitLines } from "#src/lines.ts";
import { PROFILE_RULES, type ProfileRule } from "#src/source-profile/rules.ts";
import { textParser } from "#src/text/text-parser.ts";

/** What a bundle of source files is claimed as; no file name claims it. */
export const SOURCE_BUNDLE: MediaType = "text/x-aa-source-bundle";

/** The most lines quoted for one rule; the rest are counted. */
const MAX_QUOTES = 5;
/** A longer line is made by a tool, not written, and is not looked at. */
const MAX_LINE = 500;
/** One source file, as text. */
export interface SourceFile {
  readonly path: string;
  readonly text: string;
}

/** A bundle starts with this much space, so no file's first bytes are taken for a PDF's or another's. */
const SNIFFED = 1024;

/** Source files as the one text the profile is made from, with control characters made spaces. */
export const sourceBundle = (files: readonly SourceFile[]): string => {
  const plain = files.map(({ path, text }) => ({
    path: path.replace(/\p{Cc}/gu, " "),
    text: text.replace(/[^\P{Cc}\t\r\n]/gu, " "),
  }));
  return " ".repeat(SNIFFED) + JSON.stringify(plain);
};

interface Quote {
  readonly path: string;
  readonly line: number;
  readonly text: string;
}

function quotesFor(rule: ProfileRule, files: readonly (SourceFile & { lines: string[] })[]) {
  const quotes: Quote[] = [];
  let count = 0;
  for (const { path, lines } of files) {
    if (rule.files?.test(path) === false) continue;
    // One file that says the same thing on many lines is quoted once.
    const at = lines.findIndex((line) => line.length <= MAX_LINE && rule.line.test(line));
    if (at === -1) continue;
    count += 1;
    if (quotes.length < MAX_QUOTES) {
      quotes.push({ path, line: at + 1, text: (lines[at] ?? "").trim() });
    }
  }
  return { rule, quotes, count };
}

/**
 * The security profile: for each rule that a file meets, what the line shows and the line itself,
 * with its file and number; then what was looked for and not found, which proves nothing.
 */
function profile(bundle: string): ParsedSegment[] {
  const files = (JSON.parse(bundle) as SourceFile[]).map((file) => ({
    ...file,
    lines: splitLines(file.text),
  }));
  const found = PROFILE_RULES.map((rule) => quotesFor(rule, files));
  const segments = found
    .filter(({ count }) => count > 0)
    .map(({ rule, quotes, count }) => {
      const more = count > quotes.length ? [`  and in ${count - quotes.length} more files`] : [];
      return {
        text: [
          `${rule.topic}: ${rule.shows}, in ${count} ${count === 1 ? "file" : "files"}`,
          ...quotes.map(({ path, line, text }) => `  ${path}, line ${line}: ${text}`),
          ...more,
        ].join("\n"),
      };
    });
  const missing = found
    .filter(({ count }) => count === 0)
    .map(({ rule }) => `  ${rule.topic}: ${rule.shows}`);
  if (missing.length === 0) return segments;
  return [
    ...segments,
    { text: ["Looked for, and not seen in these files:", ...missing].join("\n") },
  ];
}

/** Turns a bundle of source files into their security profile, in the parse sandbox. */
export const sourceProfileParser = textParser(SOURCE_BUNDLE, profile);

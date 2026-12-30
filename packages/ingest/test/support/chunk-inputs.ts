import { join } from "node:path";
import type { ParsedSegment } from "@aa/core";

/**
 * Synthetic parser outputs for the chunking golden files (guardrail 6): the shapes the real
 * parsers give (a document's headings and paragraphs, a workbook's rows, a PDF's pages, one
 * paragraph longer than a chunk), built from a fixed word list so they are the same every run.
 */
const WORDS = [
  "the",
  "agency",
  "applies",
  "security",
  "patches",
  "to",
  "internet-facing",
  "services",
  "within",
  "two",
  "weeks",
  "of",
  "release",
  "and",
  "records",
  "each",
  "change",
  "in",
  "its",
  "register",
  "multi-factor",
  "authentication",
  "is",
  "enforced",
  "for",
  "privileged",
  "users",
];

/** `count` words from the list, starting at `from`, as one sentence per 12 words. */
function words(count: number, from = 0): string {
  const out: string[] = [];
  for (let i = 0; i < count; i++) {
    const word = WORDS[(from + i * 7) % WORDS.length] ?? "";
    out.push((i + 1) % 12 === 0 ? `${word}.` : word);
  }
  return out.join(" ");
}

/** Headings and paragraphs, one segment each, with their lines. */
function policy(): ParsedSegment[] {
  const blocks = [
    "# Synthetic Patching Policy",
    words(40, 1),
    words(90, 2),
    "## Scope",
    words(150, 3),
    words(120, 4),
    "## Responsibilities",
    words(30, 5),
    words(200, 6),
    "### Exceptions",
    words(60, 7),
  ];
  let line = 1;
  return blocks.map((text) => {
    const segment = { text, lineStart: line, lineEnd: line };
    line += 2;
    return segment;
  });
}

/** Rows of two sheets, one segment per row, with their cell ranges. */
function workbook(): ParsedSegment[] {
  return [1, 2].flatMap((page) =>
    Array.from({ length: 50 }, (_, i) => ({
      text: `Control ${page}.${i + 1}\t${words(9, i)}\tEffective`,
      page,
      cellRange: `A${i + 1}:C${i + 1}`,
    })),
  );
}

/** A PDF's lines, three pages, line numbers starting again on each page. */
function pages(): ParsedSegment[] {
  return [1, 2, 3].flatMap((page) =>
    Array.from({ length: 12 }, (_, i) => ({
      text: words(25, page * 10 + i),
      page,
      lineStart: i + 1,
      lineEnd: i + 1,
    })),
  );
}

/** One paragraph of 1,000 words over 50 lines, then a short one. */
function longParagraph(): ParsedSegment[] {
  const lines = Array.from({ length: 50 }, (_, i) => words(20, i));
  return [
    { text: lines.join("\n"), lineStart: 3, lineEnd: 52 },
    { text: words(10), lineStart: 54, lineEnd: 54 },
  ];
}

export const CHUNK_INPUTS: Readonly<Record<string, () => ParsedSegment[]>> = {
  policy,
  workbook,
  pages,
  "long-paragraph": longParagraph,
};

export const chunkGoldenPath = (name: string) =>
  join(import.meta.dir, "..", "fixtures", `${name}.chunks.golden.json`);

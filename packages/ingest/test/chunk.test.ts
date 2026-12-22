import { describe, expect, test } from "bun:test";
import { Chunk, ChunkContext, EvidenceFileId, type ParsedSegment } from "@aa/core";
import { CHUNKS_TABLE } from "@aa/store";
import fc from "fast-check";
import { boundingRange } from "#src/cells.ts";
import { chunkRows } from "#src/chunk-rows.ts";
import { CHUNK_TOKENS, chunkSegments, countTokens, OVERLAP_TOKENS } from "#src/index.ts";
import { CHUNK_INPUTS, chunkGoldenPath } from "./support/chunk-inputs.ts";

describe("chunkSegments: golden files", () => {
  for (const [name, make] of Object.entries(CHUNK_INPUTS)) {
    test(`${name} chunks to its golden output`, async () => {
      expect(chunkSegments(make())).toEqual(await Bun.file(chunkGoldenPath(name)).json());
    });
  }

  test("the golden files show the spec's splits: headings, pages, rows, overlap, long text", async () => {
    const golden = async (name: string): Promise<Chunk[]> => Bun.file(chunkGoldenPath(name)).json();
    const policy = await golden("policy");
    expect(policy.slice(1).every((chunk) => chunk.text.startsWith("#"))).toBe(true);
    const pages = await golden("pages");
    expect(pages.map((chunk) => chunk.page)).toEqual([1, 2, 3]);
    const rows = await golden("workbook");
    expect(rows.map((chunk) => [chunk.page, chunk.cellRange])).toContainEqual([1, "A23:C48"]);
    expect(rows[0]?.text.split("\n")).toHaveLength(26);
    const long = await golden("long-paragraph");
    expect(long.every((chunk) => (chunk.tokens ?? 0) <= CHUNK_TOKENS)).toBe(true);
    expect(long[1]?.lineStart).toBeLessThan(long[0]?.lineEnd ?? 0);
  });
});

describe("chunkSegments", () => {
  test("joins paragraphs with a blank line and rows of a table with a line break", () => {
    const chunks = chunkSegments([
      { text: "First paragraph.", lineStart: 1, lineEnd: 1 },
      { text: "Second paragraph.", lineStart: 3, lineEnd: 4 },
      { text: "a\tb", cellRange: "A1:B1" },
      { text: "c\td", cellRange: "A2:B2" },
    ]);
    expect(chunks).toEqual([
      {
        text: "First paragraph.\n\nSecond paragraph.\n\na\tb\nc\td",
        lineStart: 1,
        lineEnd: 4,
        cellRange: "A1:B2",
        context: "",
        tokens: 10,
      },
    ]);
  });

  test("gives no chunk for empty text, and tags chunks of an inner file", () => {
    expect(chunkSegments([{ text: "" }, { text: " \n\t" }])).toEqual([]);
    expect(chunkSegments([{ text: "x" }], ["a.zip", "b.txt"])).toEqual([
      { entryPath: ["a.zip", "b.txt"], text: "x", context: "File: a.zip > b.txt", tokens: 1 },
    ]);
  });

  test("carries up to 15% of a full chunk into the next", () => {
    const sentence = (n: number) => ({
      text: `${"word ".repeat(49)}end${n}.`,
      lineStart: n,
      lineEnd: n,
    });
    const chunks = chunkSegments(Array.from({ length: 12 }, (_, i) => sentence(i + 1)));
    // 51 tokens a sentence: 7 fit in a chunk, and one (51 <= 60) is carried into the next.
    expect(chunks.map((chunk) => [chunk.lineStart, chunk.lineEnd, chunk.tokens])).toEqual([
      [1, 7, 357],
      [7, 12, 306],
    ]);
    expect(OVERLAP_TOKENS / CHUNK_TOKENS).toBe(0.15);
  });

  test("counts words, numbers and each punctuation mark as tokens", () => {
    expect(countTokens("ISM-1234: patch in 48 hours, (critical)")).toBe(12);
    expect(countTokens("Zugriffskontrolle über MFA")).toBe(3);
    expect(countTokens("   ")).toBe(0);
  });
});

describe("boundingRange", () => {
  test("spans the rows of a chunk, columns in sheet order", () => {
    expect(boundingRange(["A1:C1", "A2:C2"])).toBe("A1:C2");
    expect(boundingRange(["B5", "Z3", "AA9:AB9"])).toBe("B3:AB9");
    expect(boundingRange(["D4"])).toBe("D4");
    expect(boundingRange([])).toBeUndefined();
    expect(boundingRange(["A1", "not a range"])).toBeUndefined();
  });
});

const WORD = fc.stringMatching(/^[A-Za-z0-9]{1,12}$|^[.,;:()-]$/);
const TEXT = fc
  .array(fc.tuple(WORD, fc.constantFrom(" ", " ", "\n", "\t")), { maxLength: 700 })
  .map((parts) => parts.flat().join(""));
const SEGMENTS = fc
  .array(fc.tuple(TEXT, fc.boolean(), fc.boolean(), fc.nat(3)), { maxLength: 12 })
  .map((drafts) => {
    let line = 1;
    let page = 1;
    return drafts.map(([text, lines, row, turn]): ParsedSegment => {
      if (turn === 0) page += 1;
      const lineCount = text.split("\n").length;
      const segment = {
        text,
        page,
        ...(lines ? { lineStart: line, lineEnd: line + lineCount - 1 } : {}),
        ...(row ? { cellRange: `A${line}:C${line}` } : {}),
      };
      line += lineCount + 1;
      return segment;
    });
  });

describe("chunkSegments: properties", () => {
  test("chunks are valid, within size, on one page, in order, and lose no text", () => {
    fc.assert(
      fc.property(SEGMENTS, (segments) => {
        const chunks = chunkSegments(segments);
        const all = chunks.map((chunk) => chunk.text).join("\n");
        for (const [i, chunk] of chunks.entries()) {
          // Stored as `chunkRows` stores it: the chunk, and its context row when it has one.
          for (const { table, record } of chunkRows(EvidenceFileId.generate(), [chunk])) {
            const schema = table === CHUNKS_TABLE ? Chunk : ChunkContext;
            expect(schema.safeParse(record).success).toBe(true);
          }
          expect(chunk.tokens).toBe(countTokens(chunk.text));
          expect(chunk.tokens).toBeGreaterThan(0);
          expect(chunk.tokens ?? 0).toBeLessThanOrEqual(CHUNK_TOKENS);
          const before = chunks[i - 1];
          if (before !== undefined)
            expect(chunk.page ?? 0).toBeGreaterThanOrEqual(before.page ?? 0);
          if (
            before?.lineStart !== undefined &&
            chunk.lineStart !== undefined &&
            before.page === chunk.page
          ) {
            expect(chunk.lineStart).toBeGreaterThanOrEqual(before.lineStart);
          }
        }
        for (const segment of segments) {
          if (countTokens(segment.text) === 0) continue;
          if (countTokens(segment.text) <= CHUNK_TOKENS) {
            const home = chunks.find(
              (chunk) => chunk.page === segment.page && chunk.text.includes(segment.text),
            );
            expect(home).toBeDefined();
          } else {
            for (const token of segment.text.match(/\S+/g) ?? []) expect(all).toContain(token);
          }
        }
      }),
      { numRuns: 150 },
    );
  });
});

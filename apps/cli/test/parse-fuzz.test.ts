import { describe, expect, test } from "bun:test";
import { join } from "node:path";
import { err, MB, ParseOutput } from "@aa/core";
import {
  buildZip,
  fuzzInputs,
  GOLDEN,
  goldenPath,
  PDF_UNAWAITED_PREFETCH,
  readFixture,
} from "@aa/parse/testing";
import { parseInSandbox, SANDBOX_ERRORS } from "@aa/sandbox";
import fc from "fast-check";
import { BINARY, withCompiledBinary } from "./compiled-binary.ts";
import { SOURCE } from "./parse-fixtures.ts";

const COMMANDS = {
  source: SOURCE,
  compiled: [BINARY, "__parse"],
} as const satisfies Record<string, [string, ...string[]]>;

/** What a parser may answer with through the sandbox: text, or one of its own closed failures. */
const PARSER_FAILURES = [SANDBOX_ERRORS.parse_failed, SANDBOX_ERRORS.limit_exceeded];

withCompiledBinary();

describe("every parser runs in the sandbox child", () => {
  for (const [kind, command] of Object.entries(COMMANDS)) {
    test(`${kind}: each golden fixture parses to its golden output`, async () => {
      for (const { file, mediaType } of GOLDEN) {
        const bytes = await readFixture(file);
        const result = await parseInSandbox({ mediaType, bytes }, { command });
        expect(result).toEqual({ ok: true, value: await Bun.file(goldenPath(file)).json() });
      }
    }, 30_000);
  }

  for (const [kind, command] of Object.entries(COMMANDS)) {
    test(`${kind}: a PDF that leaves a PDF.js rejection behind fails closed`, async () => {
      const bytes = await readFixture(PDF_UNAWAITED_PREFETCH);
      const result = await parseInSandbox({ mediaType: "application/pdf", bytes }, { command });
      expect(result).toEqual(err(SANDBOX_ERRORS.parse_failed));
    });

    test(`${kind}: in an archive that PDF alone fails, wherever it stands`, async () => {
      const files = [
        { name: "a.pdf", data: await readFixture("sample.pdf") },
        { name: "damaged.pdf", data: await readFixture(PDF_UNAWAITED_PREFETCH) },
        { name: "note.txt", data: "synthetic note\n" },
      ];
      for (const order of [files, [...files].reverse()]) {
        const job = { mediaType: "application/zip", bytes: buildZip(order) };
        const result = await parseInSandbox(job, { command });
        const entries = result.ok ? (result.value.entries ?? []) : [];
        const status = Object.fromEntries(entries.map((e) => [e.path.join("/"), e.status]));
        expect(status).toEqual({
          "a.pdf": "parsed",
          "damaged.pdf": "failed",
          "note.txt": "parsed",
        });
      }
    });
  }
});

/** `aa __parse` as wired, with a text leaf that leaves a stray rejection in its last tick. */
const STRAY_LEAF: [string, ...string[]] = [
  process.execPath,
  join(import.meta.dir, "stray-leaf-worker.ts"),
];

test("a stray rejection from the entry next to a PDF fails the whole job, in either order", async () => {
  const files = [
    { name: "note.txt", data: "synthetic note\n" },
    { name: "sample.pdf", data: await readFixture("sample.pdf") },
  ];
  for (const order of [files, [...files].reverse()]) {
    const job = { mediaType: "application/zip", bytes: buildZip(order) };
    const result = await parseInSandbox(job, { command: STRAY_LEAF });
    expect(result).toEqual(err(SANDBOX_ERRORS.parse_failed));
  }
});

describe("memory through the compiled binary", () => {
  test("a 10 MB quoted CSV field parses well inside a 200 MB watchdog", async () => {
    const unit = 'synthetic note, with a ""quote""\r\nand a line break ';
    const field = unit.repeat(Math.ceil((10 * MB) / unit.length));
    const bytes = new TextEncoder().encode(`id,note\n1,"${field}"\n`);
    const result = await parseInSandbox(
      { mediaType: "text/csv", bytes },
      { command: COMMANDS.compiled, limits: { maxRssBytes: 200 * MB } },
    );
    // The field's line breaks are spaces in the row's text (#225).
    const expected = `1\t${field.replaceAll('""', '"').replaceAll("\r\n", " ")}`;
    expect(result.ok && result.value.segments[1]?.text === expected).toBe(true);
  }, 30_000);
});

describe("fuzzing through the compiled binary (fast-check)", () => {
  for (const { file, mediaType } of GOLDEN) {
    test(`${mediaType}: garbage and mutated ${file} always come back as a Result`, async () => {
      const original = await readFixture(file);
      await fc.assert(
        fc.asyncProperty(fuzzInputs(original), async (bytes) => {
          const job = { mediaType, bytes };
          const result = await parseInSandbox(job, { command: COMMANDS.compiled });
          if (result.ok) expect(ParseOutput.safeParse(result.value).success).toBe(true);
          else expect(PARSER_FAILURES).toContain(result.error);
        }),
        { numRuns: 25 },
      );
    }, 60_000);
  }
});

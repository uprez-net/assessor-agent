import { describe, expect, test } from "bun:test";
import { aaError, err, ok } from "@aa/core";
import { inflateSync } from "fflate";
import type { OcrEngine } from "#src/ocr/engine.ts";
import { encodePng } from "#src/ocr/png.ts";
import { pdfLeafParser, pdfParser } from "#src/pdf.ts";
import { itemsText } from "#src/pdf-page.ts";
import { expectOk } from "./support/parse.ts";
import { imagePdf, inlineImagePdf, maskPdf } from "./support/pdf-writer.ts";

/** PDF text spacing, the title label and OCR of pages with no text (#271, audit I9). */
const item = (str: string, x: number, width: number, y = 700, hasEOL = false) => ({
  str,
  hasEOL,
  width,
  height: 12,
  transform: [12, 0, 0, 12, x, y],
});

describe("itemsText", () => {
  test("a gap between two items on one line is a space; touching items stay one word", () => {
    expect(itemsText([item("Pass", 72, 24), item("word", 96, 24)])).toBe("Password");
    expect(itemsText([item("Patched", 72, 40), item("within", 118, 30)])).toBe("Patched within");
    expect(itemsText([item("Patched ", 72, 44), item("within", 118, 30)])).toBe("Patched within");
  });

  test("an item on another line starts a new line, as does PDF.js's own line end", () => {
    expect(itemsText([item("First", 72, 30), item("Second", 72, 36, 680)])).toBe("First\nSecond");
    expect(itemsText([item("First", 72, 30, 700, true), item("Second", 72, 36, 680)])).toBe(
      "First\nSecond",
    );
  });
});

describe("encodePng", () => {
  test("writes a PNG of the pixels: signature, size, and each row behind a no-filter byte", () => {
    const png = encodePng({
      width: 2,
      height: 2,
      kind: 2,
      data: Uint8Array.from([1, 2, 3, 4, 5, 6, 7, 8, 9, 10, 11, 12]),
    });
    expect([...png.subarray(0, 8)]).toEqual([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]);
    const view = new DataView(png.buffer, png.byteOffset);
    expect([view.getUint32(16), view.getUint32(20), png[24], png[25]]).toEqual([2, 2, 8, 2]);
    const idatLength = view.getUint32(33);
    const rows = inflateSync(png.subarray(41 + 2, 41 + idatLength - 4));
    expect([...rows]).toEqual([0, 1, 2, 3, 4, 5, 6, 0, 7, 8, 9, 10, 11, 12]);
  });
});

describe("PDF pages with no text", () => {
  const scan = imagePdf(4, 4, "0x0x".repeat(4), "Synthetic scanned policy");

  test("are read by OCR from the image they paint, within the OCR time budget", async () => {
    const seen: { png: Uint8Array; timeoutMs: number }[] = [];
    const engine: OcrEngine = {
      async recognize(png, timeoutMs) {
        seen.push({ png, timeoutMs });
        return ok([{ lines: ["Backups are tested quarterly."], confidence: 91.4 }]);
      },
      close: async () => undefined,
    };
    const output = expectOk(await pdfLeafParser(engine).parse(scan));
    expect(output.segments).toEqual([
      {
        text: "Backups are tested quarterly.",
        lineStart: 1,
        lineEnd: 1,
        confidence: 91,
        page: 1,
        label: 'PDF "Synthetic scanned policy"',
      },
    ]);
    expect(seen).toHaveLength(1);
    expect(seen[0]?.png.subarray(1, 4)).toEqual(new TextEncoder().encode("PNG"));
    expect(seen[0]?.timeoutMs).toBeLessThanOrEqual(30_000);
  });

  test.each([
    ["an inline image", inlineImagePdf(8, 8, "00FF".repeat(32))],
    ["a stencil mask", maskPdf(8, 8, "0FF0".repeat(4))],
  ])("are read by OCR when the scan is %s", async (_form, pdf) => {
    const sizes: number[] = [];
    const engine: OcrEngine = {
      async recognize(png) {
        sizes.push(new DataView(png.buffer, png.byteOffset).getUint32(16));
        return ok([{ lines: ["Synthetic scanned line."], confidence: 80 }]);
      },
      close: async () => undefined,
    };
    const output = expectOk(await pdfLeafParser(engine).parse(pdf));
    expect(output.segments.map((segment) => segment.text)).toEqual(["Synthetic scanned line."]);
    expect(sizes).toEqual([8]);
  });

  test("an OCR engine error fails the PDF, as it fails an image file", async () => {
    const failure = aaError("INTERNAL_PARSE_FAILED", "synthetic OCR failure");
    const engine: OcrEngine = {
      recognize: async () => err(failure),
      close: async () => undefined,
    };
    expect(await pdfLeafParser(engine).parse(scan)).toEqual(err(failure));
  });

  test("give no text without OCR, and a PDF of scanned pages only needs OCR, as an image does", async () => {
    expect(expectOk(await pdfParser.parse(scan))).toMatchObject({
      segments: [],
      status: "needs_ocr",
    });
  });
});

import {
  err,
  fromPromise,
  fromThrowable,
  MAX_SEGMENT_LABEL_CHARS,
  ok,
  PARSE_LIMITS,
  type ParsedSegment,
  type ParseLimits,
  type Result,
} from "@aa/core";
import type { PDFDocumentProxy, PDFPageProxy } from "unpdf/pdfjs";
import { PARSE_ERRORS, toUnreadable } from "#src/errors.ts";
import { type LeafParser, PASS_THROUGH_GUARD } from "#src/leaf.ts";
import { splitLines } from "#src/lines.ts";
import { MEDIA } from "#src/media-types.ts";
import type { OcrEngine } from "#src/ocr/engine.ts";
import { ocrSegments } from "#src/ocr/image-parser.ts";
import { encodePng } from "#src/ocr/png.ts";
import { itemsText, largestImage } from "#src/pdf-page.ts";
import { blockSegments } from "#src/text/blocks.ts";

/**
 * PDF.js options. `isEvalSupported: false` is a spec rule; the PDF.js build inside unpdf 3.1.0
 * has no eval path left, so it is kept for any later build. No font, CMap or WASM location is
 * given and worker fetches are off, so nothing is ever fetched; system fonts and font faces are
 * off; PDF.js logs errors only (its warnings would go to stdout, the sandbox's reply channel).
 */
export const PDFJS_OPTIONS = {
  isEvalSupported: false,
  useWorkerFetch: false,
  useSystemFonts: false,
  disableFontFace: true,
  useWasm: false,
  isOffscreenCanvasSupported: false,
  isImageDecoderSupported: false,
  enableXfa: false,
  verbosity: 0,
} as const;

/** What a read of the document gives: its title, if it names one, and every page's segments. */
interface ReadDocument {
  readonly title: string | undefined;
  readonly segments: ParsedSegment[];
}

/** OCR for pages with no text, and how much of its time budget is left (#271). */
interface PageOcr {
  readonly engine: OcrEngine;
  readonly limits: ParseLimits;
  spentMs: number;
}

/**
 * A page with no text read by OCR from the largest image it paints, inside the walk's image
 * limits; the whole document shares one OCR time budget (`maxOcrMs`), so the sandbox's own
 * timeout is never the limit. An image OCR cannot read leaves the page without text.
 */
async function ocrPage(page: PDFPageProxy, ocr: PageOcr, paintImage: number) {
  const left = ocr.limits.maxOcrMs - ocr.spentMs;
  if (left <= 0) return [];
  const image = await largestImage(page, paintImage);
  if (image === undefined || image.width * image.height > ocr.limits.maxImagePixels) return [];
  const started = performance.now();
  const read = await ocr.engine.recognize(encodePng(image), left);
  ocr.spentMs += performance.now() - started;
  return read.ok ? ocrSegments(read.value) : [];
}

async function pageSegments(
  pdf: PDFDocumentProxy,
  pageNumber: number,
  ocr: PageOcr | undefined,
  paintImage: number,
): Promise<ParsedSegment[]> {
  const page = await pdf.getPage(pageNumber);
  try {
    const text = itemsText((await page.getTextContent()).items);
    const segments =
      text.trim() === "" && ocr !== undefined
        ? await ocrPage(page, ocr, paintImage)
        : blockSegments(splitLines(text));
    return segments.map((segment) => ({ ...segment, page: pageNumber }));
  } finally {
    page.cleanup();
  }
}

/** The document's own title (its Info dictionary), if it names one. */
async function titleOf(pdf: PDFDocumentProxy): Promise<string | undefined> {
  const metadata = await pdf.getMetadata().catch(() => undefined);
  const title = (metadata?.info as { Title?: unknown } | undefined)?.Title;
  return typeof title === "string" && title.trim() !== "" ? title.trim() : undefined;
}

async function readDocument(
  pdf: PDFDocumentProxy,
  ocr: PageOcr | undefined,
  paintImage: number,
): Promise<Result<ReadDocument>> {
  // Hard limit before any page is read (BUILD-SPEC, Parser isolation: 5,000 PDF pages).
  if (pdf.numPages > PARSE_LIMITS.maxPdfPages) return err(PARSE_ERRORS.limit);
  const segments: ParsedSegment[] = [];
  for (let pageNumber = 1; pageNumber <= pdf.numPages; pageNumber++) {
    segments.push(...(await pageSegments(pdf, pageNumber, ocr, paintImage)));
  }
  return ok({ title: await titleOf(pdf), segments });
}

/**
 * Opens the document, reads every page, and always destroys the document. PDF.js takes ownership
 * of the buffer it is given and refuses a Node Buffer, so it gets a plain copy.
 */
async function readPages(
  bytes: Uint8Array,
  ocr: PageOcr | undefined,
): Promise<Result<ReadDocument>> {
  const { getDocument, OPS } = await import("unpdf/pdfjs");
  const open = fromThrowable(getDocument, toUnreadable);
  const opening = open({ ...PDFJS_OPTIONS, data: new Uint8Array(bytes) });
  if (!opening.ok) return opening;
  const task = opening.value;
  try {
    const opened = await fromPromise(task.promise, toUnreadable);
    if (!opened.ok) return opened;
    const read = await fromPromise(
      readDocument(opened.value, ocr, OPS.paintImageXObject),
      toUnreadable,
    );
    return read.ok ? read.value : read;
  } finally {
    await task.destroy().catch(() => undefined);
  }
}

/** The label of a PDF's first segment (#272): its title, when it names one. */
const titleLabel = (title: string) => {
  const label = `PDF "${title}"`;
  return label.length <= MAX_SEGMENT_LABEL_CHARS
    ? label
    : `${label.slice(0, MAX_SEGMENT_LABEL_CHARS - 2)}…"`;
};

/**
 * PDF through the PDF.js build that unpdf ships (imported as `unpdf/pdfjs`; unpdf's own entry
 * resolves `pdfjs-dist` with `import.meta.resolve`, which the compiled binary's bytecode build
 * rejects). PDF.js is loaded on first use, so only the parse worker pays for it. Per page, one
 * segment per block of lines, with the page number and the block's line range within the page;
 * a page with no text is read by OCR when `engine` is given (#271). The first segment is
 * labelled with the document's title, if it names one.
 *
 * On opening a document PDF.js prefetches the page dictionaries under the page tree's root and
 * never awaits them (`Catalog.getPageDict`), so a damaged one rejects with nobody to see it, and
 * the text read may be missing pages. That rejection is reported in the tick after the parse
 * settles; the walk's guard (the sandbox's `failOnStrayRejection` in the parse child) waits for
 * it and fails this PDF as unreadable. Inside an archive or a message that is this entry's
 * `failed` status alone; its siblings are untouched.
 */
export function pdfLeafParser(engine?: OcrEngine): LeafParser {
  return {
    mediaType: MEDIA.pdf,
    async parse(bytes, ctx) {
      const guard = ctx?.guard ?? PASS_THROUGH_GUARD;
      const limits = ctx?.limits ?? PARSE_LIMITS;
      const ocr = engine === undefined ? undefined : { engine, limits, spentMs: 0 };
      const read = await guard(() => readPages(bytes, ocr), PARSE_ERRORS.unreadable);
      if (!read.ok) return read;
      const { title, segments } = read.value;
      // Scanned pages only, and no OCR pack to read them: recorded as an image is (#274).
      if (segments.length === 0 && ocr === undefined) {
        return ok({ mediaType: MEDIA.pdf, segments, status: "needs_ocr" });
      }
      const [first, ...rest] = segments;
      const labelled =
        first === undefined || title === undefined
          ? segments
          : [{ ...first, label: titleLabel(title) }, ...rest];
      return ok({ mediaType: MEDIA.pdf, segments: labelled });
    },
  };
}

/** The PDF leaf without OCR: image-only pages give no text, and a PDF of them only needs OCR. */
export const pdfParser: LeafParser = pdfLeafParser();

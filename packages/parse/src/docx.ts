import { fromPromise, ok, type ParserPort } from "@aa/core";
import { docxHtmlSegments } from "#src/docx-html.ts";
import { toUnreadable } from "#src/errors.ts";
import { MEDIA } from "#src/media-types.ts";

/**
 * DOCX through mammoth's HTML (#271), which keeps heading levels and tables that its raw text
 * flattens: headings become `#` lines the chunker follows, and each table row carries its header
 * cells (`docxHtmlSegments`). A DOCX has no fixed pages, so positions are paragraphs, counted from
 * 1, empty ones and table cells' included. Images are left out, not inlined as data: mammoth gets
 * an image converter that gives no source. mammoth never opens files the document links to (its
 * `externalFileAccess` is off by default). It is loaded on first use, so only the parse worker
 * pays for it.
 */
export const docxParser: ParserPort = {
  mediaType: MEDIA.docx,
  async parse(bytes) {
    const { default: mammoth } = await import("mammoth");
    const buffer = Buffer.from(bytes.buffer, bytes.byteOffset, bytes.byteLength);
    const options = {
      ignoreEmptyParagraphs: false,
      convertImage: mammoth.images.imgElement(async () => ({ src: "" })),
    };
    const html = await fromPromise(mammoth.convertToHtml({ buffer }, options), toUnreadable);
    return html.ok
      ? ok({ mediaType: MEDIA.docx, segments: docxHtmlSegments(html.value.value) })
      : html;
  },
};

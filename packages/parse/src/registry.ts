import {
  type MediaType,
  ok,
  PARSE_LIMITS,
  type ParseLimits,
  type ParseOutput,
  type ParserPort,
  type Result,
  type StrayRejectionGuard,
} from "@aa/core";
import { csvParser } from "#src/csv.ts";
import { docxParser } from "#src/docx.ts";
import { parseEml } from "#src/email/eml-parser.ts";
import { parseMsg } from "#src/email/msg-parser.ts";
import { type LeafParser, PASS_THROUGH_GUARD } from "#src/leaf.ts";
import { markdownParser } from "#src/markdown.ts";
import { MEDIA, OCR_MEDIA_TYPES } from "#src/media-types.ts";
import type { OcrEngine } from "#src/ocr/engine.ts";
import { imageLeafParsers } from "#src/ocr/image-parser.ts";
import { pdfLeafParser, pdfParser } from "#src/pdf.ts";
import { resolveMediaType } from "#src/sniff.ts";
import { sourceProfileParser } from "#src/source-profile/profile.ts";
import { textPlainParser } from "#src/text-plain.ts";
import { ExpansionBudget } from "#src/tree/budget.ts";
import type { ContainerParser } from "#src/tree/context.ts";
import { canParse, parseResolved, type Walk } from "#src/tree/walk.ts";
import { xlsxParser } from "#src/xlsx.ts";
import { parseZip } from "#src/zip/zip-parser.ts";

/**
 * Parsers of single files, one per media type, each in its own file; they never see what is
 * inside another file. They are never registered on their own: `createParsers` puts sniffing in
 * front of them, and a zip-based one (DOCX, XLSX) is handed only the canonical copy of a zip that
 * passed the zip checks (`ZIP_FAMILY`).
 */
export const LEAF_PARSERS: readonly LeafParser[] = [
  textPlainParser,
  markdownParser,
  csvParser,
  pdfParser,
  docxParser,
  xlsxParser,
  sourceProfileParser,
];

/**
 * The leaf parsers the parse worker registers: the built-in ones, and with an OCR engine (the
 * OCR pack) the image leaves too. Without one, images are recorded as `needs_ocr`.
 */
export function parseLeaves(ocr?: OcrEngine): readonly LeafParser[] {
  if (ocr === undefined) return LEAF_PARSERS;
  // With OCR, the PDF leaf reads pages that have no text from their images (#271).
  const others = LEAF_PARSERS.filter((leaf) => leaf.mediaType !== pdfParser.mediaType);
  return [...others, pdfLeafParser(ocr), ...imageLeafParsers(ocr)];
}

/** Parsers of files that hold other files. */
export const CONTAINER_PARSERS: ReadonlyMap<MediaType, ContainerParser> = new Map([
  [MEDIA.zip, parseZip],
  [MEDIA.eml, parseEml],
  [MEDIA.msg, parseMsg],
]);

/**
 * Parses one top-level file the caller claims is `declared`: the bytes are sniffed, the claim
 * only recorded, and archives and messages are opened down to the nesting limit, all inside the
 * limits given. `application/octet-stream` claims nothing. `guard` goes to every leaf parser;
 * the PDF leaf reads under it.
 */
export async function parseFileBytes(
  bytes: Uint8Array,
  declared: MediaType,
  leaves: readonly LeafParser[] = LEAF_PARSERS,
  limits: ParseLimits = PARSE_LIMITS,
  guard: StrayRejectionGuard = PASS_THROUGH_GUARD,
): Promise<Result<ParseOutput>> {
  const walk: Walk = {
    budget: new ExpansionBudget(limits, bytes.byteLength),
    containers: CONTAINER_PARSERS,
    leaves: new Map(leaves.map((parser) => [parser.mediaType, parser])),
    leafContext: { guard, limits },
  };
  const resolved = resolveMediaType(bytes, declared, canParse(walk));
  const parsed = await parseResolved(bytes, resolved, walk, []);
  if (!parsed.ok) return parsed;
  const { status, segments, entries } = parsed.value;
  const head = status === "needs_ocr" ? { ...resolved, status } : resolved;
  return ok(
    walk.containers.has(resolved.mediaType) || entries.length > 0
      ? { ...head, segments, entries }
      : { ...head, segments },
  );
}

/**
 * The parsers the sandbox worker registers: one per media type that can be claimed, each of
 * which sniffs the bytes it is given rather than trusting the claim it was chosen by. Image types
 * can be claimed with or without the OCR pack, so a build without it still answers `needs_ocr`
 * for a declared image. The parse
 * child passes the sandbox's `failOnStrayRejection` as `guard` (apps/cli, parse-worker); the
 * pass-through default watches for nothing and is for this package's tests.
 */
export function createParsers(
  leaves: readonly LeafParser[] = LEAF_PARSERS,
  limits: ParseLimits = PARSE_LIMITS,
  guard: StrayRejectionGuard = PASS_THROUGH_GUARD,
): ParserPort[] {
  const claimable = new Set<MediaType>([
    ...leaves.map((parser) => parser.mediaType),
    ...CONTAINER_PARSERS.keys(),
    ...OCR_MEDIA_TYPES,
    MEDIA.unknown,
  ]);
  return [...claimable].map((mediaType) => ({
    mediaType,
    parse: (bytes) => parseFileBytes(bytes, mediaType, leaves, limits, guard),
  }));
}

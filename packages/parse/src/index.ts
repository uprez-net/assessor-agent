/** @aa/parse: file-type detection, parsers (PDF, DOCX, XLSX, email, text, images, zip), positions. */
export type { LeafContext, LeafParser } from "#src/leaf.ts";
export { KNOWN_EXTENSIONS, MEDIA, mediaTypeForName } from "#src/media-types.ts";
/**
 * The OCR pack's engine: the parse worker creates one with the embedded language data and hands
 * it to `parseLeaves`, and closes it once the job is answered.
 */
export { createOcrEngine, type OcrEngine, type OcrEngineOptions } from "#src/ocr/engine.ts";
/**
 * `createParsers(undefined, PARSE_LIMITS, guard)` gives every parser the parse worker registers,
 * one per media type a caller may claim (with `application/octet-stream` for no claim). Each
 * sniffs the bytes it gets and parses them as what they are; zips, `.eml` and `.msg` come back
 * with every file inside as `entries`. The leaf parsers themselves are not exported, so none can
 * be registered without the sniffing and zip checks in front of it.
 */
export { createParsers, parseLeaves } from "#src/registry.ts";
export { SOURCE_BUNDLE, type SourceFile, sourceBundle } from "#src/source-profile/profile.ts";

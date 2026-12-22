/**
 * Test support other workspaces may use (`@aa/parse/testing`): the committed fixtures, the golden
 * fixtures and the fuzzing arbitraries, so the sandbox tests in apps/cli read and fuzz the same
 * inputs; and the synthetic file writers (zip, PDF, images) that also build the evaluation pack
 * in @aa/eval. Never imported by product code (the deps check refuses it), so none of it reaches
 * the binary.
 */

export { LEAF_PARSERS } from "#src/registry.ts";
export {
  FIXTURES,
  GOLDEN,
  type Golden,
  goldenPath,
  OCR_GOLDEN,
  PDF_UNAWAITED_PREFETCH,
  readFixture,
} from "./fixtures.ts";
export { fuzzInputs } from "./mutate.ts";
export { imagePdf, simplePdf } from "./pdf-writer.ts";
export { type Bitmap, drawText, encodePng, encodeTiff } from "./text-image.ts";
export { type UnzippedEntry, unzipEntries } from "./unzip.ts";
export { buildZip, storedZip } from "./zip-builder.ts";

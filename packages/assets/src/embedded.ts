// The OCR pack (BUILD-SPEC, Package decisions: OCR; owner decision on #75): tessdata's
// LSTM-only `eng` model (best, converted to integer) as @tesseract.js-data/eng 1.0.0 ships it,
// gzip-compressed. Its SHA-256 and licence are recorded in tools/checks (embedded-data.ts).
import engTrainedData from "@tesseract.js-data/eng/4.0.0_best_int/eng.traineddata.gz" with {
  type: "file",
};
import ism0909Catalog from "#src/ism/2026.09.4/ISM_catalog.json" with { type: "file" };
import ism0909NonClassified from "#src/ism/2026.09.4/ISM_NON_CLASSIFIED-baseline_profile.json" with {
  type: "file",
};
import ism0909OfficialSensitive from "#src/ism/2026.09.4/ISM_OFFICIAL_SENSITIVE-baseline_profile.json" with {
  type: "file",
};
import ism0909Protected from "#src/ism/2026.09.4/ISM_PROTECTED-baseline_profile.json" with {
  type: "file",
};
import ism0909Secret from "#src/ism/2026.09.4/ISM_SECRET-baseline_profile.json" with {
  type: "file",
};
import ism0909TopSecret from "#src/ism/2026.09.4/ISM_TOP_SECRET-baseline_profile.json" with {
  type: "file",
};
import ism0909Manifest from "#src/ism/2026.09.4/snapshot.json" with { type: "file" };
import ism1218Catalog from "#src/ism/2026.12.18/ISM_catalog.json" with { type: "file" };
import ism1218NonClassified from "#src/ism/2026.12.18/ISM_NON_CLASSIFIED-baseline_profile.json" with {
  type: "file",
};
import ism1218OfficialSensitive from "#src/ism/2026.12.18/ISM_OFFICIAL_SENSITIVE-baseline_profile.json" with {
  type: "file",
};
import ism1218Protected from "#src/ism/2026.12.18/ISM_PROTECTED-baseline_profile.json" with {
  type: "file",
};
import ism1218Secret from "#src/ism/2026.12.18/ISM_SECRET-baseline_profile.json" with {
  type: "file",
};
import ism1218TopSecret from "#src/ism/2026.12.18/ISM_TOP_SECRET-baseline_profile.json" with {
  type: "file",
};
import ism1218Manifest from "#src/ism/2026.12.18/snapshot.json" with { type: "file" };
import ocrSelfTest from "#src/ocr/self-test.png" with { type: "file" };
import type { AssetTable } from "#src/reader.ts";

/** Asset keys of the OCR pack. */
export const OCR_ASSETS = {
  /** The language data the OCR engine is started with. */
  languageData: "ocr/eng.traineddata.gz",
  /**
   * A synthetic image of `OCR_SELF_TEST_TEXT` in a pixel font, drawn by @aa/parse's test
   * support, that `aa doctor` reads through the parse sandbox to prove OCR works offline.
   */
  selfTestImage: "ocr/self-test.png",
} as const;

/** The text in the OCR self-test image, line by line. */
export const OCR_SELF_TEST_TEXT = ["ACCESS CONTROL POLICY", "SECURITY REVIEW"] as const;

/**
 * Bun gives a `with { type: "file" }` import as the file's path (in `/$bunfs/` when compiled),
 * while TypeScript types a `.json` import as the file's content, so each such import is cast.
 */
const path = (imported: unknown): string => imported as string;

/**
 * The ISM releases bundled, each in `src/ism/<version>/` (BUILD-SPEC, Package decisions): ASD's
 * OSCAL catalogue and five baseline profiles (NC, OS, P, S, TS), byte for byte as ASD published
 * them, and our `snapshot.json` manifest (schema `IsmSnapshotManifest` in `@aa/core`), which pins
 * each file's SHA-256 and records its source, licence and attribution. `@aa/controls` checks
 * every file against its pinned hash before it parses it. Adding a release needs no change to
 * `@aa/controls`: put its files in `src/ism/<version>/` and list each one here under its key.
 * The embedded-files test fails until every file under `src/ism/` is listed.
 */
const ISM_2026_09_4 = "ism/2026.09.4";
const ISM_2026_12_18 = "ism/2026.12.18";
const ISM_FILES: AssetTable = {
  [`${ISM_2026_09_4}/snapshot.json`]: path(ism0909Manifest),
  [`${ISM_2026_09_4}/ISM_catalog.json`]: path(ism0909Catalog),
  [`${ISM_2026_09_4}/ISM_NON_CLASSIFIED-baseline_profile.json`]: path(ism0909NonClassified),
  [`${ISM_2026_09_4}/ISM_OFFICIAL_SENSITIVE-baseline_profile.json`]: path(ism0909OfficialSensitive),
  [`${ISM_2026_09_4}/ISM_PROTECTED-baseline_profile.json`]: path(ism0909Protected),
  [`${ISM_2026_09_4}/ISM_SECRET-baseline_profile.json`]: path(ism0909Secret),
  [`${ISM_2026_09_4}/ISM_TOP_SECRET-baseline_profile.json`]: path(ism0909TopSecret),
  [`${ISM_2026_12_18}/snapshot.json`]: path(ism1218Manifest),
  [`${ISM_2026_12_18}/ISM_catalog.json`]: path(ism1218Catalog),
  [`${ISM_2026_12_18}/ISM_NON_CLASSIFIED-baseline_profile.json`]: path(ism1218NonClassified),
  [`${ISM_2026_12_18}/ISM_OFFICIAL_SENSITIVE-baseline_profile.json`]:
    path(ism1218OfficialSensitive),
  [`${ISM_2026_12_18}/ISM_PROTECTED-baseline_profile.json`]: path(ism1218Protected),
  [`${ISM_2026_12_18}/ISM_SECRET-baseline_profile.json`]: path(ism1218Secret),
  [`${ISM_2026_12_18}/ISM_TOP_SECRET-baseline_profile.json`]: path(ism1218TopSecret),
};

/**
 * Every file embedded in the `aa` binary, by asset key (BUILD-SPEC, Build rules: embedded assets
 * are added with `with { type: "file" }` imports and read through this package).
 */
export const EMBEDDED_FILES: AssetTable = {
  [OCR_ASSETS.languageData]: engTrainedData,
  [OCR_ASSETS.selfTestImage]: ocrSelfTest,
  ...ISM_FILES,
};

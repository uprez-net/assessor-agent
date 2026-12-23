/**
 * @aa/export: controls matrix XLSX, report drafts DOCX, Markdown, sealed package.
 * `loadDecidedControls` reads what every deliverable rests on: the controls an assessor decided,
 * with their evidence references (principle P4). `exportEngagement` builds the controls matrix
 * (P6-T1, FR-32) and the report draft in DOCX and Markdown (P6-T2, FR-33, FR-47, FR-49) of
 * `aa export` into the encrypted `exports/` and, with `--out`, writes the stored exports in
 * clear (`writeStoredExports`). `sealEngagement` writes the signed pack of
 * `aa seal` and `verifySealedPack` checks one offline (P6-T3, FR-36); `exportAuditTrail` writes
 * the decrypted trail of `aa audit export`.
 */
export { ANNEX_COLUMNS, annexRow, annexTable } from "#src/annex.ts";
export { type AuditExportInput, exportAuditTrail } from "#src/audit-export.ts";
export {
  type DecidedControl,
  type DecidedControls,
  type EvidenceReference,
  loadDecidedControls,
} from "#src/decided.ts";
export { type ExportInput, exportEngagement, writeStoredExports } from "#src/export.ts";
export {
  controlsMatrixCsv,
  controlsMatrixRow,
  controlsMatrixTable,
  controlsMatrixXlsx,
} from "#src/matrix.ts";
export { ASD_TEMPLATE, reportDraft } from "#src/report.ts";
export { reportDocx } from "#src/report-docx.ts";
export { reportMarkdown } from "#src/report-markdown.ts";
export {
  DRAFT_NOTE,
  type ReportBlock,
  type ReportDraft,
  type ReportInput,
  type ReportSection,
} from "#src/report-model.ts";
export { PACK_AUDIT_TRAIL, PACK_EXPORTS, type SealInput, sealEngagement } from "#src/seal.ts";
export { type PackVerifyOptions, verifySealedPack } from "#src/verify.ts";

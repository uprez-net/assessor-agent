import { z } from "zod";

/**
 * What a path queued for ingest is (#257), checked by the sidecar as `aa ingest` checks it before
 * it unlocks: a folder, a ZIP archive, another file, missing, or there but not readable.
 */
export const EvidencePathKind = z.enum(["folder", "zip", "file", "missing", "unreadable"]);
export type EvidencePathKind = z.infer<typeof EvidencePathKind>;

/** The longest path the app sends or the sidecar names back, in UTF-16 code units. */
export const EVIDENCE_PATH_MAX = 4_096;
/** The most paths one check takes: a large drop of separate files. */
export const EVIDENCE_PATHS_MAX = 500;

export const EvidencePathCheck = z.strictObject({
  path: z.string().max(EVIDENCE_PATH_MAX),
  kind: EvidencePathKind,
});
export type EvidencePathCheck = z.infer<typeof EvidencePathCheck>;

/**
 * The file extensions the parsers recognise, for the evidence picker's filter (#257). The parse
 * package's own table is checked against this list by a test, so the two cannot drift; a file is
 * still read by its content, so "All files" stays offered beside it.
 */
export const EVIDENCE_FILE_EXTENSIONS: readonly string[] = [
  "txt",
  "log",
  "csv",
  "md",
  "markdown",
  "pdf",
  "docx",
  "xlsx",
  "pptx",
  "zip",
  "eml",
  "msg",
  "png",
  "jpg",
  "jpeg",
  "gif",
  "tif",
  "tiff",
];

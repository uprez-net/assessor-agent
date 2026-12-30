import {
  aaError,
  type EvidenceChunkView,
  type EvidenceFileId,
  type EvidenceLibraryItem,
  err,
  ok,
  type Result,
} from "@aa/core";
import { screenChunk } from "@aa/guards";
import { CHUNKS_TABLE, type EngagementStore, EVIDENCE_FILES_TABLE } from "@aa/store";
import { partialEvidence } from "#src/connectors/partial.ts";
import type { OpenEngagement } from "#src/engagement/session.ts";
import { shown } from "#src/output.ts";

/**
 * The Evidence library (P14-T8): what is stored in the engagement, decrypted only here in the
 * sidecar and sent to the app for the screen in hand. Read-only: nothing is written, audited or
 * changed, and no file is opened outside the store.
 */

/** An open engagement's files, and its log, which knows the imports that did not finish. */
type LoggedStore = Pick<OpenEngagement, "store" | "log">;

const FILE_FIELDS = [
  "id",
  "ingestedAt",
  "parseStatus",
  "originalPath",
  "mediaType",
  "sizeBytes",
  "label",
  "suppliedBy",
  "parseFailure",
] as const;

export const NO_SUCH_FILE = aaError("USER_NOT_FOUND", "There is no such evidence file");

/**
 * Characters that could reorder or hide text when it is drawn, as one replacement character
 * each, so a quote's offsets still point at the same characters. Line ends and tabs stay.
 */
const HIDDEN = /[\p{Cc}\u061C\u200E\u200F\u202A-\u202E\u2066-\u2069]/gu;
const KEPT = new Set(["\n", "\t"]);
export const displayText = (text: string): string =>
  text.replace(HIDDEN, (c) => (KEPT.has(c) ? c : "\uFFFD"));

/** Every chunk's file, to count them; the chunks' own text is not opened. */
async function chunkCounts(store: EngagementStore): Promise<Result<Map<string, number>>> {
  const chunks = await store.listFields(CHUNKS_TABLE, ["fileId"]);
  if (!chunks.ok) return chunks;
  const counts = new Map<string, number>();
  for (const { fileId } of chunks.value) counts.set(fileId, (counts.get(fileId) ?? 0) + 1);
  return ok(counts);
}

/** Every stored evidence file, oldest first, as the Evidence library lists it. */
export async function listEvidence({
  store,
  log,
}: LoggedStore): Promise<Result<EvidenceLibraryItem[]>> {
  const files = await store.listFields(EVIDENCE_FILES_TABLE, FILE_FIELDS);
  if (!files.ok) return files;
  const counts = await chunkCounts(store);
  if (!counts.ok) return counts;
  const partial = partialEvidence(log);
  return ok(
    files.value.map((file) => ({
      id: file.id,
      name: shown(file.originalPath),
      mediaType: shown(file.mediaType),
      sizeBytes: file.sizeBytes,
      label: file.label,
      ...(file.suppliedBy !== undefined && { suppliedBy: shown(file.suppliedBy) }),
      ingestedAt: file.ingestedAt,
      parseStatus: file.parseStatus,
      ...(file.parseFailure !== undefined && { parseFailure: file.parseFailure }),
      chunks: counts.value.get(file.id) ?? 0,
      ...(partial(file.originalPath) && { partial: true as const }),
    })),
  );
}

/** One file of the library with its chunks, and what the injection screen flags in each (FR-15). */
export async function evidenceDetail(
  opened: LoggedStore,
  fileId: EvidenceFileId,
): Promise<Result<{ file: EvidenceLibraryItem; chunks: EvidenceChunkView[] }>> {
  const { store } = opened;
  const files = await listEvidence(opened);
  if (!files.ok) return files;
  const file = files.value.find((item) => item.id === fileId);
  if (file === undefined) return err(NO_SUCH_FILE);
  const ids = await store.listFields(CHUNKS_TABLE, ["id", "fileId"]);
  if (!ids.ok) return ids;
  const chunks: EvidenceChunkView[] = [];
  let previous = "";
  for (const { id } of ids.value.filter((chunk) => chunk.fileId === fileId)) {
    const chunk = await store.get(CHUNKS_TABLE, id);
    if (!chunk.ok) return chunk;
    if (chunk.value === null) continue;
    const { text, entryPath } = chunk.value;
    chunks.push({
      ...(entryPath !== undefined && { entryPath: shown(entryPath.join("/")) }),
      text: displayText(text),
      flags: screenChunk(text, previous),
    });
    previous = text;
  }
  return ok({ file, chunks });
}

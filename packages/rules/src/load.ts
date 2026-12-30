import {
  type Chunk,
  type EvidenceFile,
  type EvidenceFileId,
  type EvidenceKind,
  ok,
  type Result,
} from "@aa/core";
import { CHUNKS_TABLE, type EngagementStore, EVIDENCE_FILES_TABLE, MAX_GET_MANY } from "@aa/store";
import { ownLines, type RuleDocument, type RuleInput } from "#src/input.ts";
import { documentMetadata, FRONT_LINES } from "#src/metadata.ts";
import { loadRfis, loadSettings, type RuleContext, settingsInput } from "#src/settings.ts";

/**
 * The rule input of one unlocked engagement: every evidence file with its chunks, decrypted into
 * memory, and the rule settings and RFI log stored for it with `context` (settings.ts). The chunks
 * are read in one pass in id (creation) order and grouped under their file (#134), not fetched
 * one by one.
 */
export async function loadRuleInput(
  store: EngagementStore,
  context: RuleContext = {},
): Promise<Result<RuleInput>> {
  const files = await store.list(EVIDENCE_FILES_TABLE);
  if (!files.ok) return files;
  const stored = await store.list(CHUNKS_TABLE);
  if (!stored.ok) return stored;
  const chunks = new Map<EvidenceFileId, Chunk[]>(files.value.map((file) => [file.id, []]));
  for (const chunk of stored.value) chunks.get(chunk.fileId)?.push(chunk);
  const documents: RuleDocument[] = files.value.map((file) => ({
    file,
    chunks: chunks.get(file.id) ?? [],
  }));
  const settings = await loadSettings(store);
  if (!settings.ok) return settings;
  const rfis = await loadRfis(store);
  if (!rfis.ok) return rfis;
  return ok({ documents, ...settingsInput(settings.value, rfis.value, context) });
}

/** `file` with its first chunks: enough of them to hold its front page. */
async function frontOf(
  store: EngagementStore,
  file: EvidenceFile,
  ids: readonly string[],
): Promise<Result<RuleDocument>> {
  let front: RuleDocument = { file, chunks: [] };
  for (let at = 0; at < ids.length; at += MAX_GET_MANY) {
    const read = await store.getMany(CHUNKS_TABLE, ids.slice(at, at + MAX_GET_MANY));
    if (!read.ok) return read;
    front = { file, chunks: [...front.chunks, ...read.value] };
    if (ownLines(front).length >= FRONT_LINES) break;
  }
  return ok(front);
}

/**
 * The kind of evidence each of `files` is, as the evidence register (FR-40) would give it: for
 * files stored after the rules ran, so the caps of FR-23 hold for them too (#302). A file with no
 * known kind is left out.
 */
export async function kindsOfFiles(
  store: EngagementStore,
  files: readonly EvidenceFile[],
): Promise<Result<Map<EvidenceFileId, EvidenceKind>>> {
  const rows = await store.listFields(CHUNKS_TABLE, ["id", "fileId"]);
  if (!rows.ok) return rows;
  const chunkIds = Map.groupBy(rows.value, (row) => row.fileId);
  const kinds = new Map<EvidenceFileId, EvidenceKind>();
  for (const file of files) {
    const front = await frontOf(store, file, chunkIds.get(file.id)?.map(({ id }) => id) ?? []);
    if (!front.ok) return front;
    const { kind } = documentMetadata(front.value);
    if (kind !== undefined) kinds.set(file.id, kind);
  }
  return ok(kinds);
}

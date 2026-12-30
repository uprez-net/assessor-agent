import type { IsmSource } from "@aa/controls";
import {
  type Chunk,
  type ChunkId,
  type ControlDetails,
  currentDecisions,
  currentDetails,
  currentProposals,
  type Decision,
  type EvidenceFileId,
  ok,
  type Proposal,
  type Result,
  type Span,
  terminalText,
} from "@aa/core";
import { listDecisions } from "@aa/memory";
import {
  CHUNKS_TABLE,
  CONTROL_DETAILS_TABLE,
  EVIDENCE_FILES_TABLE,
  PROPOSALS_TABLE,
} from "@aa/store";
import type { ReviewEvidence, ReviewItem } from "@aa/ui";
import { scopedControls } from "#src/controls/engagement.ts";
import type { OpenEngagement } from "#src/engagement/session.ts";

/**
 * The review queue (P5-T5): every control in scope, in baseline order, with its current
 * proposal, decision and details (#172, #173) and the evidence chunks the proposal cites.
 * Client text is made safe for a terminal here, before the screen sees it.
 */

/** The cited chunks, read once each however many proposals cite them. */
async function citedChunks(
  opened: OpenEngagement,
  proposals: readonly Proposal[],
): Promise<Result<Map<ChunkId, Chunk>>> {
  const chunks = new Map<ChunkId, Chunk>();
  for (const span of proposals.flatMap((p) => p.citations)) {
    if (chunks.has(span.chunkId)) continue;
    const chunk = await opened.store.get(CHUNKS_TABLE, span.chunkId);
    if (!chunk.ok) return chunk;
    if (chunk.value !== null) chunks.set(span.chunkId, chunk.value);
  }
  return ok(chunks);
}

/** A proposal's citations grouped by chunk, in the order first cited. */
function evidenceOf(
  citations: readonly Span[],
  chunks: ReadonlyMap<ChunkId, Chunk>,
  files: ReadonlyMap<EvidenceFileId, string>,
): ReviewEvidence[] {
  const byChunk = new Map<ChunkId, Span[]>();
  for (const span of citations)
    byChunk.set(span.chunkId, [...(byChunk.get(span.chunkId) ?? []), span]);
  return [...byChunk].flatMap(([chunkId, spans]) => {
    const chunk = chunks.get(chunkId);
    if (chunk === undefined) return [];
    const file = terminalText(files.get(chunk.fileId) ?? "unknown file").replaceAll("\n", " ");
    return [{ file, text: terminalText(chunk.text), spans }];
  });
}

/** A record as shown: its rationale (the model's or the assessor's words) made safe. */
const shown = <T extends Proposal | Decision>(record: T | undefined): T | undefined =>
  record?.rationale === undefined
    ? record
    : { ...record, rationale: terminalText(record.rationale) };

/** Details as shown: every free-text field (the assessor's words) made safe, on one line. */
const DETAILS_TEXT = ["implementation", "provider", "businessDecision", "remediation"] as const;
function shownDetails(details: ControlDetails | undefined): ControlDetails | undefined {
  if (details === undefined) return undefined;
  const safe: Record<string, unknown> = { ...details };
  for (const field of DETAILS_TEXT) {
    const text = details[field];
    if (text !== undefined) safe[field] = terminalText(text).replaceAll("\n", " ");
  }
  return safe as ControlDetails;
}

export async function reviewItems(
  opened: OpenEngagement,
  source: IsmSource,
): Promise<Result<ReviewItem[]>> {
  const controls = await scopedControls(opened, source);
  if (!controls.ok) return controls;
  const proposals = await opened.store.list(PROPOSALS_TABLE);
  if (!proposals.ok) return proposals;
  const decisions = await listDecisions(opened.store);
  if (!decisions.ok) return decisions;
  const files = await opened.store.list(EVIDENCE_FILES_TABLE);
  if (!files.ok) return files;
  const details = await opened.store.list(CONTROL_DETAILS_TABLE);
  if (!details.ok) return details;
  const detailed = new Map(currentDetails(details.value).map((d) => [d.ismId, d]));
  const current = new Map(currentProposals(proposals.value).map((p) => [p.ismId, p]));
  const decided = new Map(currentDecisions(decisions.value).map((d) => [d.ismId, d]));
  const chunks = await citedChunks(opened, [...current.values()]);
  if (!chunks.ok) return chunks;
  const paths = new Map(files.value.map((file) => [file.id, file.originalPath]));
  return ok(
    controls.value.map(({ ismId, statement }) => {
      const proposal = current.get(ismId);
      return {
        control: { ismId, statement },
        proposal: shown(proposal),
        decision: shown(decided.get(ismId)),
        details: shownDetails(detailed.get(ismId)),
        evidence: evidenceOf(proposal?.citations ?? [], chunks.value, paths),
      };
    }),
  );
}

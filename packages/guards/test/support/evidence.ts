import {
  type Chunk,
  ChunkId,
  type EvidenceFileId,
  type EvidenceKind,
  EvidenceFileId as FileId,
  ok,
} from "@aa/core";
import type { GuardEvidence } from "#src/evidence.ts";

/** One synthetic chunk of the fixtures, by its alias, with the kind of its file if known. */
export interface FixtureChunk {
  readonly kind?: EvidenceKind;
  readonly text: string;
}

/** In-memory evidence for the guards, with each chunk's id by the alias the fixtures use. */
export interface FixtureEvidence {
  readonly evidence: GuardEvidence;
  readonly ids: ReadonlyMap<string, ChunkId>;
  readonly chunks: ReadonlyMap<ChunkId, Chunk>;
}

export function fixtureEvidence(fixtures: Readonly<Record<string, FixtureChunk>>): FixtureEvidence {
  const ids = new Map<string, ChunkId>();
  const chunks = new Map<ChunkId, Chunk>();
  const kinds = new Map<EvidenceFileId, EvidenceKind>();
  for (const [alias, { kind, text }] of Object.entries(fixtures)) {
    const chunk: Chunk = { id: ChunkId.generate(), fileId: FileId.generate(), text, tokens: 1 };
    ids.set(alias, chunk.id);
    chunks.set(chunk.id, chunk);
    if (kind !== undefined) kinds.set(chunk.fileId, kind);
  }
  const evidence: GuardEvidence = {
    chunk: async (id) => ok(chunks.get(id) ?? null),
    before: async () => ok(null),
    after: async () => ok(null),
    kindOf: (fileId) => kinds.get(fileId),
  };
  return { evidence, ids, chunks };
}

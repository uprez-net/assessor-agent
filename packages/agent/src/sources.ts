import type {
  Chunk,
  Control,
  EvidenceFile,
  EvidenceFileId,
  EvidenceKind,
  IsmId,
  MemoryItem,
  Result,
  RuleFinding,
} from "@aa/core";
import { type GuardEvidence, storeEvidence } from "@aa/guards";
import { type MemoryEmbedding, memoryForControl } from "@aa/memory";
import type { SearchEvidence } from "@aa/search";

/**
 * What the agent reads for one engagement (BUILD-SPEC, Agent loop, Tool rules): the gather step
 * and the read-only tools read only these, and none of them writes, opens a file or reaches the
 * network (the vector leg's embedding call aside, which `@aa/llm` audits).
 */
export interface AgentSources {
  /** The chunks by id, decrypted, and each file's kind of evidence: what the guards check. */
  readonly evidence: GuardEvidence;
  /** The best evidence chunks for some text: hybrid search, or keyword alone. */
  readonly search: SearchEvidence;
  /** Every evidence file, in ingest order; after a search, with the file of every hit. */
  readonly files: readonly EvidenceFile[];
  /** The control of the engagement's pinned release, or undefined for an id it does not hold. */
  control(ismId: IsmId): Control | undefined;
  /** The findings of the deterministic rules (Phase 3), which run before any model step. */
  readonly findings: readonly RuleFinding[];
  /** The memory items to read before proposing for `control` (`memoryForControl`). */
  memory(control: Control): Promise<Result<MemoryItem[]>>;
}

/** The store type `@aa/guards` and `@aa/memory` read (the agent never imports the store). */
type Store = Parameters<typeof storeEvidence>[0] & Parameters<typeof memoryForControl>[0];

/** What `engagementSources` binds: one unlocked engagement and what was read from it. */
export interface EngagementSourcesInput {
  readonly store: Store;
  readonly search: SearchEvidence;
  readonly embedding: MemoryEmbedding;
  /** The files as last read: a search may find one an ingest has just stored (#302). */
  files(): readonly EvidenceFile[];
  readonly controls: readonly Control[];
  readonly findings: readonly RuleFinding[];
  /** Each file's kind, from the evidence register, for the evidence-quality caps (FR-23). */
  readonly kinds: ReadonlyMap<EvidenceFileId, EvidenceKind>;
}

/** The agent's sources over one unlocked engagement. */
export function engagementSources(input: EngagementSourcesInput): AgentSources {
  const controls = new Map(input.controls.map((control) => [control.ismId, control]));
  return {
    evidence: storeEvidence(input.store, input.kinds),
    search: input.search,
    get files() {
      return input.files();
    },
    control: (ismId) => controls.get(ismId),
    findings: input.findings,
    memory: ({ ismId, statement }) =>
      memoryForControl(input.store, input.embedding, { ismId, statement }),
  };
}

/** The findings about one control: those whose subject or detail names it. */
export const findingsFor = (findings: readonly RuleFinding[], ismId: IsmId): RuleFinding[] =>
  findings.filter((finding) => finding.subject === ismId || finding.detail.includes(ismId));

/** Each evidence file's path by its id. */
export type FilePaths = Pick<ReadonlyMap<EvidenceFileId, string>, "get">;

/** The paths of `sources`' files as they are when asked: an ingest may add one mid-run (#302). */
export const pathsOf = (sources: {
  readonly files: readonly Pick<EvidenceFile, "id" | "originalPath">[];
}): FilePaths => ({
  get: (id) => sources.files.find((file) => file.id === id)?.originalPath,
});

/** A chunk as the model sees it: quoted data, its span id first. */
export const spanData = (chunk: Chunk, files: FilePaths) => ({
  spanId: chunk.id,
  file: files.get(chunk.fileId) ?? "unknown",
  text: chunk.text,
});

/**
 * A chunk with where it sits, for prompts from propose@2 and ask@4 on (#272): its page and its
 * context header (file, title, section, sheet and columns, or an email's subject, sender, date
 * and thread), built by code at ingest. The model reads them as metadata; a quote is still
 * checked against `text` alone.
 */
export const placedSpanData = (
  hit: { readonly chunk: Chunk; readonly context?: string | undefined },
  files: FilePaths,
) => {
  const { spanId, file, text } = spanData(hit.chunk, files);
  return {
    spanId,
    file,
    ...(hit.chunk.page === undefined ? {} : { page: hit.chunk.page }),
    ...(hit.context === undefined ? {} : { context: hit.context }),
    text,
  };
};

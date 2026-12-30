import {
  type AgentLoop,
  type AgentSources,
  assessControls,
  engagementSources,
  PROPOSE_PROMPT,
} from "@aa/agent";
import {
  type Control,
  type EvidenceFile,
  type EvidenceFileId,
  type EvidenceKind,
  type EvidenceRegisterRow,
  type IsmId,
  type KeywordOnlyReason,
  ok,
  type Proposal,
  type Result,
} from "@aa/core";
import { recordProposal } from "@aa/memory";
import { evidenceRegister, kindsOfFiles, type ModelStep, type RuleOutput } from "@aa/rules";
import { evidenceSearch, openKeywordIndex } from "@aa/search";
import { EVIDENCE_FILES_TABLE } from "@aa/store";
import { scopedControls } from "#src/controls/engagement.ts";
import type { OpenEngagement } from "#src/engagement/session.ts";
import type { ModelClient } from "#src/model/client.ts";
import { searchEmbedding } from "#src/model/embeddings.ts";
import type { CommandDeps } from "#src/program.ts";

/**
 * The agent loop (`@aa/agent`, P5-T3) bound to one open engagement for `aa map`, `aa gaps` and
 * `aa ask` (P5-T4): its chat model (made first, so a refused hosted provider stops the command
 * before any work, exit 2), its evidence search (keyword, hybrid when an embeddings model is
 * configured), its files and its controls in scope. The loop records each proposal in the store's
 * proposals table and audits every step; the model client audits every call.
 */
export interface EngagementAgent {
  readonly client: ModelClient;
  /** The baseline of the engagement's pinned release, less the controls marked out of scope. */
  readonly controls: readonly Control[];
  /** What the agent reads, given the rule findings (none for `aa ask`). */
  sources(rules: readonly RuleOutput[]): AgentSources;
  /** Why the evidence search last ran the keyword leg alone, if it did (#269). */
  keywordOnly(): KeywordOnlyReason | undefined;
  /** A model step that runs the loop for the controls `pick` takes from the rule outputs. */
  step(
    name: string,
    pick: (rules: readonly RuleOutput[]) => IsmId[],
    onProgress?: AgentLoop["onProgress"],
  ): AgentStep;
}

/** The agent loop as a task's model step: `left` counts the controls a stop left with no proposal. */
export type AgentStep = Required<ModelStep<Proposal[]>>;

/** The proposals of a finished step, and how many controls a stop left, for a report. */
export function proposedBy(step: AgentStep, proposals: Proposal[]) {
  const left = step.left(proposals);
  return { proposals, ...(left > 0 && { notAssessed: left }) };
}

/** Each file's kind of evidence, from the evidence register (FR-40), for the quality caps. */
function kindsOf(rules: readonly RuleOutput[], files: readonly EvidenceFile[]) {
  const register = rules.find((output) => output.engine === evidenceRegister.engine);
  const rows = (register?.rows ?? []) as EvidenceRegisterRow[];
  const byHash = new Map(rows.flatMap((row) => (row.kind ? [[row.sha256, row.kind]] : [])));
  return new Map<EvidenceFileId, EvidenceKind>(
    files.flatMap((file) => {
      const kind = byHash.get(file.sha256);
      return kind === undefined ? [] : [[file.id, kind]];
    }),
  );
}

export async function engagementAgent(
  opened: OpenEngagement,
  deps: CommandDeps,
): Promise<Result<EngagementAgent>> {
  const { store, session, log } = opened;
  const client = await deps.chatModel(opened, deps);
  if (!client.ok) return client;
  const embedding = await searchEmbedding(opened, false, deps);
  if (!embedding.ok) return embedding;
  const keyword = await openKeywordIndex(store, session);
  if (!keyword.ok) return keyword;
  const synced = await keyword.value.sync();
  if (!synced.ok) return synced;
  const listed = await store.list(EVIDENCE_FILES_TABLE);
  if (!listed.ok) return listed;
  let files = listed.value;
  /** The kinds of the files stored since, which the evidence register of this run does not hold. */
  const lateKinds = new Map<EvidenceFileId, EvidenceKind>();
  const controls = await scopedControls(opened, deps);
  if (!controls.ok) return controls;
  const embedder = "embedder" in embedding.value ? embedding.value : null;
  let keywordOnly = "reason" in embedding.value ? embedding.value.reason : undefined;
  const searchLegs = evidenceSearch(store, session, keyword.value, embedder, (reason) => {
    keywordOnly = reason;
  });
  /** The files are read again when a hit is in one stored since, by an ingest beside a question. */
  const search: typeof searchLegs = async (...query) => {
    const hits = await searchLegs(...query);
    if (!hits.ok) return hits;
    const known = new Set(files.map((file) => file.id));
    if (hits.value.every((hit) => known.has(hit.chunk.fileId))) return hits;
    const again = await store.list(EVIDENCE_FILES_TABLE);
    if (!again.ok) return again;
    const late = again.value.filter((file) => !known.has(file.id));
    const kinds = await kindsOfFiles(store, late);
    if (!kinds.ok) return kinds;
    // Before the files, by which another search beside this one tells that all is read.
    for (const [id, kind] of kinds.value) lateKinds.set(id, kind);
    files = again.value;
    return hits;
  };
  const { port, endpoint } = client.value;
  const sources = (rules: readonly RuleOutput[]) => {
    const registered = kindsOf(rules, files);
    return engagementSources({
      store,
      search,
      embedding: embedding.value,
      files: () => files,
      controls: controls.value,
      findings: rules.flatMap((output) => output.findings),
      kinds: { get: (id) => registered.get(id) ?? lateKinds.get(id) },
    });
  };
  return ok({
    client: client.value,
    controls: controls.value,
    keywordOnly: () => keywordOnly,
    sources,
    step(name, pick, onProgress) {
      let asked = 0;
      return {
        step: name,
        engine: { kind: "model", model: endpoint.model, promptVersion: PROPOSE_PROMPT.version },
        left: (proposals) => asked - proposals.length,
        run: (rules) => {
          const ismIds = pick(rules);
          asked = ismIds.length;
          // Known before the first answer, which can take minutes, so the bar has its length.
          onProgress?.(0, asked);
          return assessControls(
            {
              llm: port,
              sources: sources(rules),
              log,
              record: (proposal) => recordProposal(store, proposal),
              clock: deps.clock,
              model: endpoint.model,
              ...(deps.parallel !== undefined && { parallel: deps.parallel }),
              signal: deps.signal,
              onProgress,
            },
            ismIds,
          );
        },
      };
    },
  });
}

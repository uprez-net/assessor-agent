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
import { evidenceRegister, type ModelStep, type RuleOutput } from "@aa/rules";
import { evidenceSearch, openKeywordIndex } from "@aa/search";
import { EVIDENCE_FILES_TABLE, PROPOSALS_TABLE } from "@aa/store";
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
  ): ModelStep<Proposal[]>;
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

/** The report's count of controls a stopped run left without a proposal, when there are any. */
export const notAssessed = (asked: number, proposals: readonly Proposal[]) =>
  asked > proposals.length ? { notAssessed: asked - proposals.length } : {};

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
  const files = await store.list(EVIDENCE_FILES_TABLE);
  if (!files.ok) return files;
  const controls = await scopedControls(opened, deps);
  if (!controls.ok) return controls;
  const embedder = "embedder" in embedding.value ? embedding.value : null;
  let keywordOnly = "reason" in embedding.value ? embedding.value.reason : undefined;
  const search = evidenceSearch(store, session, keyword.value, embedder, (reason) => {
    keywordOnly = reason;
  });
  const { port, endpoint } = client.value;
  const sources = (rules: readonly RuleOutput[]) =>
    engagementSources({
      store,
      search,
      embedding: embedding.value,
      files: files.value,
      controls: controls.value,
      findings: rules.flatMap((output) => output.findings),
      kinds: kindsOf(rules, files.value),
    });
  return ok({
    client: client.value,
    controls: controls.value,
    keywordOnly: () => keywordOnly,
    sources,
    step: (name, pick, onProgress) => ({
      step: name,
      engine: { kind: "model", model: endpoint.model, promptVersion: PROPOSE_PROMPT.version },
      run: (rules) =>
        assessControls(
          {
            llm: port,
            sources: sources(rules),
            log,
            record: (proposal) => store.insert(PROPOSALS_TABLE, proposal),
            clock: deps.clock,
            model: endpoint.model,
            ...(deps.parallel !== undefined && { parallel: deps.parallel }),
            signal: deps.signal,
            onProgress,
          },
          pick(rules),
        ),
    }),
  });
}

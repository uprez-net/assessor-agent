import { SPANS_PER_CONTROL, type VersionedPrompt } from "@aa/agent";
import {
  type ControlLabel,
  type ControlRunResult,
  type Embedder,
  type EvalLabels,
  type EvalRun,
  type EvidenceFileId,
  type EvidenceKind,
  type IsmId,
  type LlmPort,
  type ModelName,
  type ModelProvider,
  mapInOrder,
  ok,
  parallelOf,
  type Result,
} from "@aa/core";
import { storeEvidence } from "@aa/guards";
import { evidenceSearch, openKeywordIndex } from "@aa/search";
import { EVIDENCE_FILES_TABLE } from "@aa/store";
import type { PackEngagement } from "#src/matrix/engagement.ts";
import { type ProposeContext, proposeControl } from "#src/matrix/propose.ts";
import { packPath } from "#src/pack.ts";
import { loadAnswerLabels, runAnswerEvaluation } from "#src/runner/ask.ts";

/** The models one matrix entry runs with. */
export interface EntryModels {
  readonly chat: LlmPort;
  /** The embedding model and its configured name, or null for keyword search alone. */
  readonly embeddings: { readonly port: Embedder; readonly model: ModelName } | null;
  /** The chat model's provider id and name, and the version its server last reported. */
  readonly provider: ModelProvider;
  readonly model: string;
  readonly serverVersion: () => string | null;
}

export interface EntryRun {
  readonly label: string;
  readonly startedAt: string;
  /** The proposal prompt version the run uses. */
  readonly prompt: VersionedPrompt;
  readonly controls: readonly ControlLabel[];
  /** The controls asked for, when they are not all the labelled ones. */
  readonly scope: readonly IsmId[] | undefined;
  readonly questions?: boolean;
  /** Controls proposed at once (`--parallel N`); 1 by default. */
  readonly parallel?: number;
}

/** Each evidence file's pack path, and its kind as the labels file it (for the quality caps). */
async function packFiles(engagement: PackEngagement, labels: EvalLabels) {
  const rows = await engagement.store.listFields(EVIDENCE_FILES_TABLE, ["id", "originalPath"]);
  if (!rows.ok) return rows;
  const kindByPath = new Map(labels.files.map((file) => [file.path, file.kind]));
  const paths = new Map<EvidenceFileId, string>();
  const kinds = new Map<EvidenceFileId, EvidenceKind>();
  for (const { id, originalPath } of rows.value) {
    const path = packPath(originalPath);
    paths.set(id, path);
    const kind = kindByPath.get(path);
    if (kind !== undefined) kinds.set(id, kind);
  }
  return ok({ paths, kinds });
}

/**
 * Runs one matrix entry over the ingested pack: for each control, search for its evidence, ask
 * the chat model for a proposal and check it with the guards. The run records the provider, the
 * model, its server's version and the prompt version, for the metrics harness.
 */
export async function runEntry(
  engagement: PackEngagement,
  labels: EvalLabels,
  models: EntryModels,
  run: EntryRun,
): Promise<Result<EvalRun>> {
  const keyword = await openKeywordIndex(engagement.store, engagement.session);
  if (!keyword.ok) return keyword;
  const synced = await keyword.value.sync();
  if (!synced.ok) return synced;
  const files = await packFiles(engagement, labels);
  if (!files.ok) return files;
  const context: ProposeContext = {
    chat: models.chat,
    prompt: run.prompt,
    evidence: storeEvidence(engagement.store, files.value.kinds),
    paths: files.value.paths,
  };
  const embedding = models.embeddings && {
    embedder: models.embeddings.port,
    model: models.embeddings.model,
  };
  const search = evidenceSearch(engagement.store, engagement.session, keyword.value, embedding);
  const results: ControlRunResult[] = [];
  const proposed = await mapInOrder(run.controls, parallelOf(run.parallel), async (control) => {
    const hits = await search(control.topic, SPANS_PER_CONTROL);
    return hits.ok ? proposeControl(context, control, hits.value) : hits;
  });
  for (const result of proposed) {
    if (!result.ok) return result;
    results.push(result.value);
  }
  const questionLabels = run.questions ? await loadAnswerLabels() : undefined;
  if (questionLabels !== undefined && !questionLabels.ok) return questionLabels;
  const questions =
    questionLabels !== undefined
      ? await runAnswerEvaluation(
          {
            llm: models.chat,
            model: models.model,
            // The pack's own assessment date, so a run does not change with the calendar.
            defaultAsOf: labels.pack.assessmentDate,
            sources: {
              evidence: context.evidence,
              search,
              files: Array.from(files.value.paths, ([id, originalPath]) => ({ id, originalPath })),
            },
          },
          questionLabels.value,
        )
      : undefined;
  if (questions !== undefined && !questions.ok) return questions;
  return ok({
    formatVersion: 1,
    run: {
      label: run.label,
      provider: models.provider,
      model: models.model,
      serverVersion: models.serverVersion(),
      promptVersions: { propose: run.prompt.version },
      startedAt: run.startedAt,
    },
    ...(run.scope !== undefined && { controlScope: [...run.scope] }),
    controls: results,
    ...(questions === undefined ? {} : { questions: questions.value }),
  });
}

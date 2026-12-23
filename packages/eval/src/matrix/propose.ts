import {
  placedSpanData,
  proposeAndVerify,
  proposeReadsPlacedSpans,
  spanData,
  type VersionedPrompt,
} from "@aa/agent";
import {
  type ControlLabel,
  type ControlRunResult,
  type EvidenceFileId,
  type LlmPort,
  ok,
  type Result,
} from "@aa/core";
import type { GuardEvidence } from "@aa/guards";
import type { KeywordHit } from "@aa/search";
import { assessmentOf } from "#src/runner/propose.ts";

/** What assessing one control needs: the model, its prompt, the guards' evidence, the paths. */
export interface ProposeContext {
  readonly chat: LlmPort;
  readonly prompt: VersionedPrompt;
  readonly evidence: GuardEvidence;
  /** Each evidence file's path in the pack. */
  readonly paths: ReadonlyMap<EvidenceFileId, string>;
}

/**
 * The control and its evidence spans, as quoted data in one user message: with each span's page
 * and context header for a prompt that reads them (propose@2 on), as `aa map` sends them.
 */
const question = (
  control: ControlLabel,
  hits: readonly KeywordHit[],
  { paths, prompt }: Pick<ProposeContext, "paths" | "prompt">,
) =>
  JSON.stringify({
    control: { ismId: control.ismId, requirement: control.topic },
    evidence: hits.map((hit) =>
      proposeReadsPlacedSpans(prompt) ? placedSpanData(hit, paths) : spanData(hit.chunk, paths),
    ),
  });

/** Peak resident memory of this process so far (`maxRSS` is in KiB). */
const peakRss = () => process.resourceUsage().maxRSS * 1024;

/**
 * Asks the model for a proposal on `control` from `hits` with the context's prompt and its
 * propose-verify step (one retry with the guards' message), and records how it ended. A model
 * error marks the control failed; a security refusal or a store error stops the run. Only spans
 * the model was shown are named by path in the citations.
 */
export async function proposeControl(
  context: ProposeContext,
  control: ControlLabel,
  hits: readonly KeywordHit[],
): Promise<Result<ControlRunResult>> {
  const started = performance.now();
  const chunkIds = hits.map(({ chunk }) => chunk.id);
  const proposed = await proposeAndVerify(
    {
      llm: context.chat,
      evidence: context.evidence,
      context: () => ({ promptVersion: context.prompt.version, chunkIds }),
    },
    [
      { role: "system", content: context.prompt.text },
      { role: "user", content: question(control, hits, context) },
    ],
  );
  if (!proposed.ok) return proposed;
  const shown = new Map<string, EvidenceFileId>(hits.map(({ chunk }) => [chunk.id, chunk.fileId]));
  const pathOf = (chunkId: string) => {
    const fileId = shown.get(chunkId);
    return fileId === undefined ? undefined : context.paths.get(fileId);
  };
  return ok({
    ...assessmentOf(control.ismId, proposed.value, pathOf),
    durationMs: Math.round(performance.now() - started),
    peakRssBytes: peakRss(),
  });
}

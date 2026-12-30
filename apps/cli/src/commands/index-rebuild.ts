import { aaError, err, type IndexRebuildReport, ok, type Result } from "@aa/core";
import { rebuildVectorIndex } from "@aa/search";
import type { Command } from "@commander-js/extra-typings";
import { DATA_DIR_HELP, dataRootFrom } from "#src/data-root.ts";
import { type OpenEngagement, withEngagement } from "#src/engagement/session.ts";
import { type ModelClientDeps, modelClient } from "#src/model/client.ts";
import { ENGAGEMENT_HELP, JSON_HELP, PARALLEL_HELP, parseParallel } from "#src/options.ts";
import { writeResult } from "#src/output.ts";
import type { CommandDeps } from "#src/program.ts";

const NOT_CONFIGURED = aaError(
  "USER_INVALID_ARGUMENT",
  "No embedding model is configured; choose one with aa model set --role embeddings",
);

/**
 * Re-embeds every chunk with the configured embeddings model, up to `deps.parallel` batches at
 * once, and records `index.rebuilt`. Stopped by `deps.signal`, the report says how many are left.
 */
export async function rebuildIndex(
  opened: OpenEngagement,
  deps: ModelClientDeps,
  onProgress?: (done: number, total: number) => void,
): Promise<Result<IndexRebuildReport>> {
  if (opened.log.modelConfig === null) return err(NOT_CONFIGURED);
  const client = await modelClient(opened, "embeddings", deps);
  if (!client.ok) return client;
  const { port, endpoint } = client.value;
  const options = { parallel: deps.parallel, onProgress, signal: deps.signal };
  const embedded = await rebuildVectorIndex(
    opened.store,
    opened.session,
    port,
    endpoint.model,
    options,
  );
  if (!embedded.ok) return embedded;
  const audited = await opened.log.append("assessor", {
    action: "index.rebuilt",
    payload: { embedded: embedded.value },
  });
  if (!audited.ok) return audited;
  const left = deps.signal?.aborted === true ? opened.store.vectorIndex.unembeddedCount() : ok(0);
  if (!left.ok) return left;
  return ok({
    engagementId: opened.store.engagementId,
    embedded: embedded.value,
    ...(left.value > 0 && { notEmbedded: left.value }),
  });
}

export function renderRebuildText({ engagementId, embedded, notEmbedded }: IndexRebuildReport) {
  if (notEmbedded === undefined) {
    return `Rebuilt the vector index of engagement ${engagementId}: embedded ${embedded} chunks.\n`;
  }
  return `Stopped the rebuild of the vector index of engagement ${engagementId}: embedded ${embedded} chunks, ${notEmbedded} left. The next search embeds the rest.\n`;
}

/**
 * `aa index rebuild --engagement <id> [--data-dir] [--json]` (P3-T2; BUILD-SPEC Vector store):
 * empties the vector index and embeds every chunk again with the configured embeddings model,
 * after a change of model, size or server model made search refuse the vector leg. The keyword
 * index needs no rebuild.
 */
export function registerIndex(program: Command, deps: CommandDeps): void {
  program
    .command("index")
    .description("manage the engagement's search index")
    .command("rebuild")
    .description("embed every chunk again with the configured embeddings model")
    .requiredOption("--engagement <id>", ENGAGEMENT_HELP)
    .option("--parallel <n>", PARALLEL_HELP, parseParallel)
    .option("--data-dir <path>", DATA_DIR_HELP)
    .option("--json", JSON_HELP)
    .action(async (options) => {
      const dataRoot = dataRootFrom(options.dataDir, deps.env);
      const runDeps = { ...deps, parallel: options.parallel };
      const result = await withEngagement(dataRoot, options.engagement, runDeps, (opened) =>
        rebuildIndex(opened, runDeps),
      );
      writeResult(result, options, renderRebuildText);
    });
}

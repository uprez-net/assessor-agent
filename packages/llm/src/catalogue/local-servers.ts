import { ok, type Result } from "@aa/core";
import { count, entriesOf, type Fields, record, strings, text } from "#src/catalogue/fields.ts";
import { type Draft, type DraftModel, openAiModels } from "#src/catalogue/openai-list.ts";
import type { CatalogueReader } from "#src/catalogue/reader.ts";

/**
 * The local servers' own model details (#265), read only: nothing here loads, unloads or
 * downloads a model. Each server's extra endpoints are best effort, so an older server still gives
 * its plain list.
 */

/**
 * llama.cpp's `llama-server`: `/v1/models` (with `meta`, and in router mode every model with its
 * `status`), then `/props` for the context size it actually runs with and its parallel slots.
 * In single-model mode the one model is loaded by definition and `/props` describes it; in router
 * mode `/props` needs a model name, so only the list is read.
 */
export async function readLlamaServer(reader: CatalogueReader): Promise<Result<Draft>> {
  const listed = await reader.list("models");
  if (!listed.ok) return listed;
  const models = openAiModels(listed.value);
  const router = models.some((model) => model.loaded !== undefined);
  if (router || models.length !== 1) return ok({ models });
  const props = record(await reader.extra("/props"));
  const settings = record(props?.default_generation_settings);
  const running = count(settings?.n_ctx);
  const [only] = models as [DraftModel];
  const slots = count(props?.total_slots);
  return ok({
    models: [{ ...only, loaded: true, ...(running !== undefined && { contextWindow: running }) }],
    ...(slots !== undefined && { slots }),
  });
}

/** How many models' `/api/show` details are read at most, and how many at once. */
const MAX_SHOWN = 40;
const SHOW_AT_ONCE = 4;

/** What Ollama's `/api/show` says about one model: its capabilities and sizes. */
function showDetails(model: DraftModel, show: Fields | undefined): DraftModel {
  if (show === undefined) return model;
  const capabilities = strings(show.capabilities);
  const info = record(show.model_info);
  const arch = text(info?.["general.architecture"]);
  const at = (key: string) => (arch === undefined ? undefined : count(info?.[`${arch}.${key}`]));
  const embeds = capabilities.includes("embedding");
  const kind = embeds
    ? "embedding"
    : capabilities.includes("thinking")
      ? "reasoning"
      : capabilities.includes("completion")
        ? "chat"
        : model.kind;
  return {
    ...model,
    kind,
    source: capabilities.length > 0 ? "listed" : model.source,
    contextWindow: at("context_length") ?? model.contextWindow,
    ...(kind === "embedding" && { embeddingDimensions: at("embedding_length") }),
  };
}

async function inBatches<T, R>(items: readonly T[], size: number, run: (item: T) => Promise<R>) {
  const out: R[] = [];
  for (let at = 0; at < items.length; at += size) {
    out.push(...(await Promise.all(items.slice(at, at + size).map(run))));
  }
  return out;
}

/**
 * Ollama: the OpenAI-compatible `/v1/models`, then its native `/api/tags` (family, parameter
 * size, quantisation, size on disk), `/api/ps` (which models are in memory now) and `/api/show`
 * per model (capabilities such as `embedding` and `thinking`, context and embedding length).
 */
export async function readOllama(reader: CatalogueReader): Promise<Result<Draft>> {
  const listed = await reader.list("models");
  if (!listed.ok) return listed;
  const [tags, running] = await Promise.all([reader.extra("/api/tags"), reader.extra("/api/ps")]);
  const tagged = new Map(entriesOf(tags).map((entry) => [text(entry.name), entry]));
  const loaded = new Set(entriesOf(running).map((entry) => text(entry.name)));
  const known = running !== undefined;
  const base = openAiModels(listed.value).map((model): DraftModel => {
    const tag = tagged.get(model.id);
    const details = record(tag?.details);
    return {
      ...model,
      parameters: text(details?.parameter_size),
      quantisation: text(details?.quantization_level),
      sizeBytes: count(tag?.size) ?? model.sizeBytes,
      ...(known && { loaded: loaded.has(model.id) }),
    };
  });
  const shown = await inBatches(base.slice(0, MAX_SHOWN), SHOW_AT_ONCE, async (model) =>
    showDetails(model, record(await reader.extra("/api/show", { body: { model: model.id } }))),
  );
  return ok({ models: [...shown, ...base.slice(MAX_SHOWN)] });
}

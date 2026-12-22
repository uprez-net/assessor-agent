import { type ModelKind, map, type Result } from "@aa/core";
import { kindFromId } from "#src/catalogue/classify.ts";
import {
  count,
  entriesOf,
  type Fields,
  idOf,
  record,
  text,
  unixSeconds,
} from "#src/catalogue/fields.ts";
import type { CatalogueReader } from "#src/catalogue/reader.ts";

/** One model as an adapter found it, before `ModelInfo` checks it. */
export type DraftModel = { readonly id: string; readonly kind: ModelKind } & Readonly<
  Record<string, unknown>
>;

/** An adapter's result: the models and, for a local server, its parallel slots. */
export interface Draft {
  readonly models: readonly DraftModel[];
  readonly slots?: number;
}

/** A parameter count as people write it: 7615616512 is "7.6B". */
export function parameterText(value: unknown): string | undefined {
  const n = count(value);
  if (n === undefined) return undefined;
  if (n >= 1e9) return `${(n / 1e9).toFixed(1).replace(/\.0$/, "")}B`;
  return `${Math.round(n / 1e6)}M`;
}

/**
 * One entry of an OpenAI-shaped list, with what the local servers add: llama-server's `meta`
 * (`n_ctx_train`, `n_embd`, `n_params`, `size`) and its router mode's `status` and
 * `context_length`, and vLLM's `max_model_len`. The kind comes from the id.
 */
export function openAiEntry(entry: Fields): DraftModel | undefined {
  const id = idOf(entry);
  if (id === undefined) return undefined;
  const kind = kindFromId(id);
  const meta = record(entry.meta);
  const status = text(record(entry.status)?.value) ?? text(entry.status);
  const outputs = record(entry.architecture)?.output_modalities;
  const embeds = Array.isArray(outputs) && outputs.includes("embedding");
  const finalKind: ModelKind = embeds ? "embedding" : kind;
  return {
    id,
    kind: finalKind,
    source: embeds ? "listed" : "inferred",
    contextWindow:
      count(entry.context_length) ?? count(entry.max_model_len) ?? count(meta?.n_ctx_train),
    ...(finalKind === "embedding" && { embeddingDimensions: count(meta?.n_embd) }),
    parameters: parameterText(meta?.n_params),
    sizeBytes: count(meta?.size),
    released: unixSeconds(entry.created),
    ...(status !== undefined && { loaded: status === "loaded" }),
  };
}

export const openAiModels = (body: unknown): DraftModel[] =>
  entriesOf(body).flatMap((entry) => openAiEntry(entry) ?? []);

/**
 * The plain list: `GET models` under the base, classified by id (OpenAI, any OpenAI-compatible
 * server, and vLLM, whose entries carry `max_model_len`).
 */
export const readOpenAiList = async (reader: CatalogueReader): Promise<Result<Draft>> =>
  map(await reader.list("models"), (body) => ({ models: openAiModels(body) }));

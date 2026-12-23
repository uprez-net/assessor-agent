import { type ModelKind, map, ok, type Result } from "@aa/core";
import { kindFromId } from "#src/catalogue/classify.ts";
import {
  count,
  entriesOf,
  type Fields,
  idOf,
  record,
  strings,
  text,
  unixSeconds,
} from "#src/catalogue/fields.ts";
import { type Draft, type DraftModel, openAiModels } from "#src/catalogue/openai-list.ts";
import type { CatalogueReader } from "#src/catalogue/reader.ts";

/**
 * The hosted providers' lists (#264), each read as the provider documents it and tested against a
 * recorded reply (22 December 2026). Where a provider says what a model is, that wins
 * (`listed`); otherwise the id decides (`inferred`).
 */

/** A request option the model lists in `supported_parameters`, or undefined when there is no list. */
function supports(entry: Fields, ...names: string[]): boolean | undefined {
  if (!Array.isArray(entry.supported_parameters)) return undefined;
  const params = strings(entry.supported_parameters);
  return names.some((name) => params.includes(name));
}

/**
 * Anthropic's `/v1/models`: every model is a chat model; the token limits are used when the
 * reply carries them (`max_input_tokens`, `max_tokens`).
 */
export const readAnthropic = async (reader: CatalogueReader): Promise<Result<Draft>> =>
  map(await reader.list("models"), (body) => ({
    models: entriesOf(body).flatMap((entry): DraftModel[] => {
      const id = idOf(entry);
      if (id === undefined) return [];
      return [
        {
          id,
          kind: "chat",
          source: "listed",
          displayName: text(entry.display_name),
          contextWindow: count(entry.max_input_tokens),
          maxOutputTokens: count(entry.max_tokens),
          released: unixSeconds(entry.created_at),
        },
      ];
    }),
  }));

/** Gemini's native list, on the pinned host, beside the OpenAI-compatible path. */
const GEMINI_NATIVE = "/v1beta/models?pageSize=1000";

/** What Gemini's generation methods say a model is for, or undefined to go by the id. */
function geminiKind(methods: readonly string[], id: string): ModelKind | undefined {
  if (methods.includes("embedContent")) return "embedding";
  if (methods.includes("generateAnswer")) return "other";
  if (methods.length > 0 && !methods.includes("generateContent")) return "audio";
  return methods.includes("generateContent") ? kindFromId(id) : undefined;
}

/**
 * Gemini: the OpenAI-compatible `models` list (ids only), then the native `models` list on the
 * same pinned host for `inputTokenLimit`, `outputTokenLimit` and `supportedGenerationMethods`
 * (`embedContent` means an embedding model). The native API takes the key as `x-goog-api-key`.
 */
export async function readGemini(reader: CatalogueReader): Promise<Result<Draft>> {
  const listed = await reader.list("models");
  if (!listed.ok) return listed;
  const native = await reader.extra(GEMINI_NATIVE, { auth: "goog-api-key" });
  const details = new Map(entriesOf(native).map((entry) => [idOf(entry), entry]));
  const models = openAiModels(listed.value).map((model): DraftModel => {
    const entry = details.get(model.id);
    if (entry === undefined) return model;
    const kind = geminiKind(strings(entry.supportedGenerationMethods), model.id);
    return {
      ...model,
      kind: kind ?? model.kind,
      source: kind === undefined ? model.source : "listed",
      displayName: text(entry.displayName),
      contextWindow: count(entry.inputTokenLimit),
      ...(kind !== "embedding" && { maxOutputTokens: count(entry.outputTokenLimit) }),
    };
  });
  return ok({ models });
}

/** OpenRouter's output modalities, as a kind. */
function modalityKind(outputs: readonly string[], reasoning: boolean | undefined): ModelKind {
  if (outputs.includes("embeddings")) return "embedding";
  if (outputs.includes("image")) return "image";
  if (outputs.includes("audio") && !outputs.includes("text")) return "audio";
  return reasoning === true ? "reasoning" : "chat";
}

function openRouterEntry(entry: Fields): DraftModel | undefined {
  const id = idOf(entry);
  if (id === undefined) return undefined;
  const architecture = record(entry.architecture);
  const outputs = strings(architecture?.output_modalities);
  const top = record(entry.top_provider);
  const kind = modalityKind(outputs, supports(entry, "reasoning"));
  return {
    id,
    kind: outputs.length === 0 ? kindFromId(id) : kind,
    source: outputs.length === 0 ? "inferred" : "listed",
    displayName: text(entry.name),
    contextWindow: count(entry.context_length) ?? count(top?.context_length),
    ...(kind !== "embedding" && {
      maxOutputTokens: count(top?.max_completion_tokens),
      supportsJsonSchema: supports(entry, "structured_outputs"),
      supportsSeed: supports(entry, "seed"),
      supportsTemperature: supports(entry, "temperature"),
    }),
    released: unixSeconds(entry.created),
  };
}

/**
 * OpenRouter: `/api/v1/models` (modalities, `context_length`, `top_provider`, and
 * `supported_parameters`, which say per model whether `structured_outputs`, `seed` and
 * `temperature` are taken) and `/api/v1/embeddings/models` for its embedding models.
 */
export async function readOpenRouter(reader: CatalogueReader): Promise<Result<Draft>> {
  const listed = await reader.list("models");
  if (!listed.ok) return listed;
  const embeddings = await reader.extra("embeddings/models");
  const models = [...entriesOf(listed.value), ...entriesOf(embeddings)].flatMap(
    (entry) => openRouterEntry(entry) ?? [],
  );
  return ok({ models });
}

/** The Vercel AI Gateway's `type` of a model, as a kind. */
const GATEWAY_KINDS: Readonly<Record<string, ModelKind>> = {
  language: "chat",
  embedding: "embedding",
  reranking: "rerank",
  image: "image",
  video: "other",
  speech: "audio",
  transcription: "audio",
  realtime: "audio",
};

function gatewayEntry(entry: Fields): DraftModel | undefined {
  const id = idOf(entry);
  if (id === undefined) return undefined;
  const type = text(entry.type);
  const listed = type === undefined ? undefined : (GATEWAY_KINDS[type] ?? "other");
  const reasoning = strings(entry.tags).includes("reasoning");
  const kind = listed === "chat" && reasoning ? "reasoning" : (listed ?? kindFromId(id));
  const chat = kind === "chat" || kind === "reasoning";
  return {
    id,
    kind,
    source: listed === undefined ? "inferred" : "listed",
    displayName: text(entry.name),
    contextWindow: count(entry.context_window),
    ...(chat && {
      maxOutputTokens: count(entry.max_tokens),
      supportsJsonSchema: supports(entry, "structured_outputs"),
      supportsSeed: supports(entry, "seed"),
      ...(typeof entry.temperature === "boolean" && { supportsTemperature: entry.temperature }),
    }),
    released: unixSeconds(entry.released) ?? unixSeconds(entry.created),
  };
}

/**
 * The Vercel AI Gateway's `/models`: each model's `type` (language, embedding, reranking, image,
 * video, speech, transcription, realtime), `context_window`, `max_tokens`, `tags` (`reasoning`)
 * and `supported_parameters`. Field names checked against the live list on 22 December 2026.
 */
export const readVercelGateway = async (reader: CatalogueReader): Promise<Result<Draft>> =>
  map(await reader.list("models"), (body) => ({
    models: entriesOf(body).flatMap((entry) => gatewayEntry(entry) ?? []),
  }));

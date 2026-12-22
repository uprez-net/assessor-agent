import { type ModelEndpoint, ModelName, map, type Result } from "@aa/core";
import {
  type ListModelsOptions,
  listModelInfo,
  MAX_LISTED_MODELS,
} from "#src/catalogue/catalogue.ts";
import { entriesOf, idOf } from "#src/catalogue/fields.ts";

/**
 * The model names in a listing body: the OpenAI shape (`{ data: [{ id }] }`) that every provider
 * in the registry answers with, or Ollama's native `{ models: [{ name }] }`. Names that are not
 * valid model names are dropped, duplicates kept once, in the server's order, sorted for a list.
 */
export function modelNamesOf(body: unknown): ModelName[] {
  const names = new Set<ModelName>();
  for (const entry of entriesOf(body)) {
    const name = ModelName.safeParse(idOf(entry));
    if (name.success) names.add(name.data);
    if (names.size >= MAX_LISTED_MODELS) break;
  }
  return [...names].sort((a, b) => a.localeCompare(b));
}

/**
 * The names of the models an endpoint offers, sorted: `listModelInfo` without the details, for
 * callers that need only names (`aa setup`'s server check).
 */
export const listModels = async (
  endpoint: Pick<ModelEndpoint, "provider" | "baseUrl">,
  options: ListModelsOptions,
): Promise<Result<ModelName[]>> =>
  map(await listModelInfo(endpoint, options), ({ models }) =>
    models.map(({ id }) => id).sort((a, b) => a.localeCompare(b)),
  );

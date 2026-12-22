import {
  type ApiKey,
  type ModelCatalogue,
  type ModelEndpoint,
  type ModelInfo,
  type ModelRole,
  modelsForRole,
  ok,
  type Result,
  sizeText,
  tokensText,
} from "@aa/core";
import { type EndpointPolicy, listModelInfo } from "@aa/llm";
import type { Env } from "#src/data-root.ts";
import type { Choice } from "#src/prompt/prompter.ts";

/**
 * What listing a provider's models needs (#265, #267): the role they are for, and the allow-list
 * policy, so a listing obeys the hosted gate as a model call does (refused for OS, P, S and TS,
 * and sent to a hosted provider only once the assessor allowed it).
 */
export interface Listing {
  readonly role: ModelRole;
  readonly policy: EndpointPolicy;
  readonly env: Env;
  /** The model the role uses now with this provider: offered first and marked "in use". */
  readonly inUse?: string | undefined;
}

/** The models `endpoint` lists that fit the role, in the catalogue's order, and its slots. */
export async function offeredModels(
  endpoint: Pick<ModelEndpoint, "provider" | "baseUrl">,
  listing: Listing,
  apiKey: ApiKey | null,
): Promise<Result<ModelCatalogue>> {
  const { policy, env, role } = listing;
  const listed = await listModelInfo(endpoint, { policy, env, apiKey });
  if (!listed.ok) return listed;
  return ok({ ...listed.value, models: modelsForRole(listed.value.models, role) });
}

/**
 * One listed model as a choice: its id; its kind, and "loaded" when a local server has it in
 * memory, as badges; its context window, dimensions, parameters, quantisation and size as the
 * hint, so typing "128k" or "q4" filters the list too.
 */
export function modelChoice(model: ModelInfo, inUse?: string): Choice<string> {
  const details = [
    model.contextWindow === undefined ? undefined : `${tokensText(model.contextWindow)} context`,
    model.embeddingDimensions === undefined ? undefined : `${model.embeddingDimensions} dimensions`,
    model.parameters,
    model.quantisation,
    model.sizeBytes === undefined ? undefined : sizeText(model.sizeBytes),
    model.id === inUse ? "in use" : undefined,
  ].filter((detail) => detail !== undefined);
  return {
    value: model.id,
    label: model.id,
    badges: [model.kind, ...(model.loaded === true ? ["loaded"] : [])],
    ...(details.length > 0 && { hint: details.join(" · ") }),
  };
}

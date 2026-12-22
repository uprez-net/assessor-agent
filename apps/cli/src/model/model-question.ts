import {
  type ApiKey,
  aaError,
  DEFAULT_EMBEDDING_MODEL,
  err,
  exitCodeFor,
  factsOf,
  type ModelCatalogue,
  type ModelEndpoint,
  type ModelFacts,
  ModelName,
  ok,
  type Result,
} from "@aa/core";
import { MODEL_HELP, MODEL_LIST_HELP } from "#src/model/explain.ts";
import { type Listing, modelChoice, offeredModels } from "#src/model/offered.ts";
import type { Prompter } from "#src/prompt/prompter.ts";

/** The model picked for one role, and the facts its provider's list gave, if it was listed. */
export interface PickedModel {
  readonly name: string;
  readonly facts?: ModelFacts | undefined;
}

/** What asking for the model needs: the endpoint so far, the key to list with, the prompter. */
export interface ModelQuestion {
  readonly endpoint: Pick<ModelEndpoint, "provider" | "baseUrl">;
  readonly apiKey: ApiKey | null;
  readonly prompter: Prompter;
  readonly warn: (line: string) => void;
}

const OTHER = "\u0001other";
const NEEDS_MODEL = aaError(
  "USER_INVALID_ARGUMENT",
  "--model is required when there is no terminal to ask on",
);

const named = (name: Result<string>): Result<PickedModel> =>
  name.ok ? ok({ name: name.value }) : name;

/** The model name typed, checked as a name, with `initial` filled in. */
async function typedModel(
  prompter: Prompter,
  initial: string | undefined,
): Promise<Result<string>> {
  const typed = await prompter.text({
    message: "Model name",
    help: MODEL_HELP,
    ...(initial !== undefined && { defaultValue: initial }),
    validate: (name) =>
      ModelName.safeParse(name.trim()).success ? undefined : "Type a model name",
  });
  return typed.ok ? ok(typed.value.trim()) : typed;
}

/** The model offered first: the one in use, else the provider's usual embeddings model. */
function preferredOf(question: ModelQuestion, listing: Listing): string | undefined {
  if (listing.inUse !== undefined) return listing.inUse;
  return listing.role === "embeddings"
    ? DEFAULT_EMBEDDING_MODEL[question.endpoint.provider]
    : undefined;
}

/**
 * One of the listed models, or Other… and a typed name. A typed name the list has gets its facts;
 * one it does not have is kept, with a warning, since a provider may serve more than it lists.
 */
async function pickListed(
  question: ModelQuestion,
  catalogue: ModelCatalogue,
  listing: Listing,
): Promise<Result<PickedModel>> {
  const { prompter } = question;
  const { models, slots } = catalogue;
  const preferred = preferredOf(question, listing);
  const choices = [
    ...models.map((model) => modelChoice(model, listing.inUse)),
    { value: OTHER, label: "Other…", hint: "type a name the list does not show" },
  ];
  const initial = models.find((model) => model.id === preferred)?.id ?? models[0]?.id;
  const picked = await prompter.select({
    message: `Model (${models.length} offered)`,
    help: MODEL_LIST_HELP,
    choices,
    ...(initial !== undefined && { initialValue: initial }),
  });
  if (!picked.ok) return picked;
  const name = picked.value === OTHER ? await typedModel(prompter, undefined) : ok(picked.value);
  if (!name.ok) return name;
  const listed = models.find((model) => model.id === name.value);
  if (listed === undefined) {
    question.warn(
      `aa: warning: ${name.value} is not among the models ${new URL(question.endpoint.baseUrl).host} lists for this role; check the name\n`,
    );
  }
  return ok({ name: name.value, facts: listed && factsOf(listed, slots) });
}

/**
 * The model for one role (#265, #267): `given` when an option named it; else, at a terminal, one
 * picked from the models the provider lists for the role (asked with the key just chosen), with
 * Other… to type any name. When the list cannot be read, why, and the name typed. The hosted
 * gate's refusal is returned as it is (exit 2), never turned into a typed name.
 */
export async function askModel(
  question: ModelQuestion,
  given: PickedModel | undefined,
  listing: Listing | undefined,
): Promise<Result<PickedModel>> {
  if (given !== undefined) return ok(given);
  const { prompter } = question;
  if (!prompter.interactive) return err(NEEDS_MODEL);
  if (listing === undefined) return named(await typedModel(prompter, undefined));
  const listed = await offeredModels(question.endpoint, listing, question.apiKey);
  if (!listed.ok && exitCodeFor(listed.error.code) === 2) return listed;
  if (listed.ok && listed.value.models.length > 0)
    return pickListed(question, listed.value, listing);
  const why = listed.ok ? "it lists none for this role" : listed.error.message;
  question.warn(`aa: the models could not be listed: ${why}; type the name instead\n`);
  return named(await typedModel(prompter, preferredOf(question, listing)));
}

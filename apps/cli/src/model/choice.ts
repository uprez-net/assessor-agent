import {
  type AaError,
  ApiKey,
  ApiKeyEnvVar,
  type ApiKeySource,
  aaError,
  err,
  ModelEndpoint,
  type ModelProvider,
  map,
  ok,
  type Result,
} from "@aa/core";
import { providerProfile } from "@aa/llm";
import type { Env } from "#src/data-root.ts";
import {
  BASE_URL_HELP,
  KEY_HELP,
  keyVariableHelp,
  keyVariableUnset,
  MODEL_HELP,
} from "#src/model/explain.ts";
import type { Prompter } from "#src/prompt/prompter.ts";

/** What asking for a model needs: the prompter, the environment the key is read from, warnings. */
export interface ChoiceDeps {
  readonly prompter: Prompter;
  readonly env: Env;
  readonly warn: (line: string) => void;
}

/** The options that choose one role's model (`aa model set`, and `aa init` for chat). */
export interface ModelChoiceOptions {
  readonly model?: string | undefined;
  readonly baseUrl?: string | undefined;
  /** `--key-env <VAR>`: the environment variable read for the key at run time. */
  readonly keyEnv?: string | undefined;
}

/** One role's endpoint, and a key typed at the terminal for the OS keychain, if one was. */
export interface ModelChoice {
  readonly endpoint: ModelEndpoint;
  /** Stored only once the whole configuration passed its checks; never written anywhere else. */
  readonly typedKey: ApiKey | null;
}

const needs = (option: string): AaError =>
  aaError("USER_INVALID_ARGUMENT", `${option} is required when there is no terminal to ask on`);
const BAD_CHOICE = aaError(
  "USER_INVALID_ARGUMENT",
  "The model choice is invalid: check the base URL (http(s), no user name, query or fragment), the model name and the key variable (A-Z, 0-9 and _, not AA_)",
);

/** The given value, else the answer at the terminal, else `missing`. */
const given = (
  value: string | undefined,
  prompter: Prompter,
  question: { readonly message: string; readonly help?: string },
  missing: AaError,
): Promise<Result<string>> => {
  if (value !== undefined) return Promise.resolve(ok(value));
  return prompter.interactive ? prompter.text(question) : Promise.resolve(err(missing));
};

/** The base URL: given, the registry's, or (`openai-compatible`) asked. */
function baseUrlOf(
  provider: ModelProvider,
  options: ModelChoiceOptions,
  prompter: Prompter,
): Promise<Result<string>> {
  const base = providerProfile(provider).base;
  const fallback = base.kind === "user" ? undefined : base.url;
  const question = { message: "Base URL", help: BASE_URL_HELP };
  return given(options.baseUrl ?? fallback, prompter, question, needs("--base-url"));
}

interface KeyAnswer {
  readonly source: ApiKeySource;
  readonly typedKey: ApiKey | null;
}

type KeyWay = "env" | "keychain" | "none";

/** Why a typed variable name is refused, or undefined to accept it. */
const variableProblem = (name: string): string | undefined =>
  ApiKeyEnvVar.safeParse(name.trim()).error?.issues[0]?.message;

/** The variable that holds the key, typed, with the provider's usual one offered. */
function variableOf(usual: string | null, prompter: Prompter): Promise<Result<string>> {
  const shown = usual ?? "MY_PROVIDER_API_KEY";
  return prompter.text({
    message: "Name of the environment variable that holds the key",
    help: keyVariableHelp(shown),
    ...(usual !== null && { defaultValue: usual }),
    validate: variableProblem,
  });
}

/** The masked prompt for an API key kept in the OS keychain (Amendment A1). */
export const API_KEY_PROMPT = "API key (stored in the OS keychain)";

/**
 * Where the key is found. `--key-env` names the variable. A local server needs none. Otherwise,
 * at a terminal, the assessor picks an environment variable (the provider's usual one offered,
 * any other typed) or types the key for the OS keychain (masked, never echoed); with no
 * terminal, the provider's usual variable, or none for `openai-compatible`. The key itself is
 * never an option, so it is not in shell history.
 */
async function keyOf(
  provider: ModelProvider,
  options: ModelChoiceOptions,
  prompter: Prompter,
): Promise<Result<KeyAnswer>> {
  const env = (variable: string) =>
    ({ source: { from: "env", variable: variable.trim() }, typedKey: null }) as KeyAnswer;
  if (options.keyEnv !== undefined) return ok(env(options.keyEnv));
  const profile = providerProfile(provider);
  const none: KeyAnswer = { source: { from: "none" }, typedKey: null };
  if (profile.base.kind === "default") return ok(none);
  const usual = profile.keyVariable;
  if (!prompter.interactive) return ok(usual === null ? none : env(usual));
  const choices: { value: KeyWay; label: string; hint: string }[] = [
    {
      value: "env",
      label: `an environment variable${usual === null ? "" : ` (${usual})`}`,
      hint: "read each time aa calls the model",
    },
    { value: "keychain", label: "the OS keychain", hint: "type the key now; it is kept there" },
  ];
  if (usual === null)
    choices.push({ value: "none", label: "no key", hint: "the server needs none" });
  const way = await prompter.select({ message: "Where is the API key?", help: KEY_HELP, choices });
  if (!way.ok) return way;
  if (way.value === "none") return ok(none);
  if (way.value === "env") return map(await variableOf(usual, prompter), env);
  const typed = await prompter.password({ message: API_KEY_PROMPT });
  if (!typed.ok) return typed;
  return map(ApiKey.from(typed.value.trim()), (key) => ({
    source: { from: "keychain" },
    typedKey: key,
  }));
}

/**
 * One role's endpoint for `provider`, from the options and, at a terminal, the questions they
 * leave open: base URL (the registry's unless `openai-compatible`), model name, key source. The
 * caller checks the whole configuration (`checkConfig`) before anything is stored. A key
 * variable that is not set where aa runs now is warned about, so the first model call does not
 * fail without saying why.
 */
export async function askModelChoice(
  provider: ModelProvider,
  options: ModelChoiceOptions,
  deps: ChoiceDeps,
): Promise<Result<ModelChoice>> {
  const { prompter } = deps;
  const baseUrl = await baseUrlOf(provider, options, prompter);
  if (!baseUrl.ok) return baseUrl;
  const question = { message: "Model name", help: MODEL_HELP };
  const model = await given(options.model, prompter, question, needs("--model"));
  if (!model.ok) return model;
  const key = await keyOf(provider, options, prompter);
  if (!key.ok) return key;
  const endpoint = ModelEndpoint.safeParse({
    provider,
    baseUrl: baseUrl.value.trim(),
    model: model.value.trim(),
    apiKey: key.value.source,
  });
  if (!endpoint.success) return err(BAD_CHOICE);
  const { apiKey } = endpoint.data;
  if (apiKey.from === "env" && !deps.env[apiKey.variable])
    deps.warn(keyVariableUnset(apiKey.variable));
  return ok({ endpoint: endpoint.data, typedKey: key.value.typedKey });
}

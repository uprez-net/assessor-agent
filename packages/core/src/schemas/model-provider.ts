import { z } from "zod";
import { ModelProvider } from "#src/constants.ts";
import { ModelFacts } from "#src/schemas/model-facts.ts";

/** The two model roles, configured separately so a hosted chat model can pair with local embeddings. */
export const ModelRole = z.enum(["chat", "embeddings"]);
export type ModelRole = z.infer<typeof ModelRole>;

/**
 * The name of an environment variable that holds an API key, given at run time (Amendment A1):
 * the portable POSIX form, uppercase letters, digits and `_`, not starting with a digit. Names
 * starting `AA_` are the app's own settings and are refused, so a config edit cannot send one of
 * them as a key. Any other variable can still be named (even an unrelated secret such as
 * `GITHUB_TOKEN`), so the name is shown wherever the config is. The name is on the
 * plaintext-on-disk list; the key it names never is.
 */
export const ApiKeyEnvVar = z
  .string()
  .regex(/^[A-Z_][A-Z0-9_]{0,127}$/, "an environment variable name is A-Z, 0-9 and _")
  .refine((name) => !name.startsWith("AA_"), "AA_ variables are the app's own, not API keys")
  .brand<"ApiKeyEnvVar">();
export type ApiKeyEnvVar = z.infer<typeof ApiKeyEnvVar>;

/**
 * Where a provider's API key is found; never the key itself. `keychain` reads the OS keychain
 * entry bound to the provider id and the endpoint's origin (`apiKeyEntryName` in `@aa/llm`), `env`
 * reads the named variable, and `none` is for a server that needs no key.
 */
export const ApiKeySource = z.discriminatedUnion("from", [
  z.strictObject({ from: z.literal("none") }),
  z.strictObject({ from: z.literal("keychain") }),
  z.strictObject({ from: z.literal("env"), variable: ApiKeyEnvVar }),
]);
export type ApiKeySource = z.infer<typeof ApiKeySource>;

const MAX_URL_LENGTH = 2048;
const URL_PROTOCOLS: ReadonlySet<string> = new Set(["http:", "https:"]);

/**
 * Parses an absolute http(s) URL with no user name, password, query or fragment (any of which
 * could carry a key); anything else is null. The one URL check for model endpoints.
 */
export function parsePlainHttpUrl(text: string): URL | null {
  if (/[?#]/.test(text)) return null;
  const url = URL.parse(text);
  const plain =
    url !== null && URL_PROTOCOLS.has(url.protocol) && url.username === "" && url.password === "";
  return plain ? url : null;
}

/**
 * A model endpoint's base URL, such as `http://127.0.0.1:8080/v1` or `https://api.openai.com/v1`,
 * stored in the WHATWG serialised form (lowercase host, punycode, canonical IP), which is the form
 * the endpoint classifier and the HTTP client read. Whether it is hosted is decided from its host
 * by `@aa/llm`, which also requires https for a hosted endpoint.
 */
export const ModelEndpointUrl = z
  .string()
  .max(MAX_URL_LENGTH)
  .refine((text) => parsePlainHttpUrl(text) !== null, {
    message: "base URL must be http(s) with no user name, password, query or fragment",
    abort: true,
  })
  .overwrite((text) => new URL(text).href);
export type ModelEndpointUrl = z.infer<typeof ModelEndpointUrl>;

/** A model name as providers spell it: `gpt-4.1-mini`, `qwen3:32b`, `anthropic/claude-sonnet-4`. */
export const ModelName = z
  .string()
  .regex(/^[A-Za-z0-9][A-Za-z0-9._:/@+-]{0,199}$/, "invalid model name");
export type ModelName = z.infer<typeof ModelName>;

/**
 * One configured model: which provider, where, which model and where its API key is found.
 * `facts` are what the provider's list said about the model when it was picked (#264): its
 * context window, output cap and request options. Without them the provider registry's defaults
 * apply, as for a model name typed in.
 */
export const ModelEndpoint = z.strictObject({
  provider: ModelProvider,
  baseUrl: ModelEndpointUrl,
  model: ModelName,
  apiKey: ApiKeySource,
  facts: ModelFacts.optional(),
});
export type ModelEndpoint = z.infer<typeof ModelEndpoint>;

/**
 * The engagement's model configuration (Amendment A1): one schema for config, `aa model list`
 * output and audit payloads. It never holds an API key. `allowHosted` records `--allow-hosted`
 * and is off unless given; `@aa/llm`'s hosted policy decides whether the endpoints may be used.
 */
export const ProviderConfig = z.strictObject({
  chat: ModelEndpoint,
  embeddings: ModelEndpoint,
  allowHosted: z.boolean().default(false),
});
export type ProviderConfig = z.infer<typeof ProviderConfig>;

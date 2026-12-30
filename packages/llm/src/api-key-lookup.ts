import {
  type AaError,
  ApiKey,
  ApiKeySource,
  aaError,
  andThen,
  base32,
  err,
  fromBase32,
  isKeychainUnavailable,
  KeyStoreEntryName,
  type KeyStorePort,
  type ModelEndpoint,
  ModelProvider,
  mapErr,
  ok,
  parsePlainHttpUrl,
  type Result,
} from "@aa/core";
import { endpointIsPinnedBase } from "#src/provider-hosts.ts";

/** The process environment, or a stand-in for tests. */
export type Environment = Readonly<Record<string, string | undefined>>;

/** What a stored API key is bound to: the provider id and the endpoint it was issued for. */
export type KeyBinding = Pick<ModelEndpoint, "provider" | "baseUrl">;

const NO_STORED_KEY = aaError(
  "USER_NOT_FOUND",
  "No API key is stored in the OS keychain for this provider and endpoint",
);
const NO_ENTRY = aaError("USER_NOT_FOUND", "The OS keychain no longer holds the key");
const NO_ENV_KEY = aaError("USER_NOT_FOUND", "The named environment variable holds no API key");
const BAD_REQUEST = aaError("INTERNAL_UNEXPECTED", "The API key provider or source is invalid");
const WRONG_HOST = aaError(
  "SECURITY_ENDPOINT_NOT_ALLOWED",
  "This provider's API key is used only with its registered https base URL; use openai-compatible for another host",
);
const HOST_TOO_LONG = aaError(
  "USER_INVALID_ARGUMENT",
  "The endpoint host is too long to name a keychain entry",
);

const ENTRY_PREFIX = "provider";
const encoder = new TextEncoder();
const decoder = new TextDecoder("utf-8", { fatal: true });

/** The checked endpoint URL of a binding, or null; a cast can forge either field. */
function bindingUrl(binding: KeyBinding): URL | null {
  const provider = ModelProvider.safeParse(binding?.provider);
  const url = typeof binding?.baseUrl === "string" ? parsePlainHttpUrl(binding.baseUrl) : null;
  return provider.success ? url : null;
}

/**
 * The keychain entry for an API key: `provider/<id>/<origin>`, where `<origin>` is lowercase
 * base32 (RFC 4648, no padding) of the endpoint's WHATWG origin: scheme, normalised host
 * (lowercase, punycode, canonical IP) and the port when it is not the scheme's default. So a key
 * stored for one host is never returned for another, two `openai-compatible` services get two
 * entries, and an http downgrade of the same host gets none. The encoding is reversible
 * (`apiKeyEntryOrigin`) and always fits `KeyStoreEntryName`, `xn--` hosts and ports included. A
 * provider id with a pinned base URL is refused for any other URL, by the same check as the
 * allow-list (`endpointIsPinnedBase`, #114), so no entry is bound to a URL calls would refuse.
 */
export function apiKeyEntryName(binding: KeyBinding): Result<KeyStoreEntryName> {
  const url = bindingUrl(binding);
  if (url === null) return err(BAD_REQUEST);
  if (!endpointIsPinnedBase(binding.provider, url)) return err(WRONG_HOST);
  const name = KeyStoreEntryName.safeParse(
    `${ENTRY_PREFIX}/${binding.provider}/${base32(encoder.encode(url.origin))}`,
  );
  return name.success ? ok(name.data) : err(HOST_TOO_LONG);
}

/** The endpoint origin an API-key entry name encodes, or null for any other name. */
export function apiKeyEntryOrigin(name: string): string | null {
  const [prefix, provider, encoded, ...rest] = name.split("/");
  const bytes = encoded === undefined ? null : fromBase32(encoded);
  if (prefix !== ENTRY_PREFIX || rest.length > 0 || bytes === null) return null;
  if (!ModelProvider.safeParse(provider).success) return null;
  try {
    return decoder.decode(bytes);
  } catch {
    return null;
  }
}

/**
 * Headless Linux has no Secret Service, so the keychain error points to the other way a key can
 * be given (issue #93). The platform error stays the non-enumerable cause, for `aa doctor`.
 */
const withEnvHint = (error: AaError): AaError =>
  isKeychainUnavailable(error)
    ? aaError(
        error.code,
        "The OS keychain is not available; name an environment variable that holds the API key instead",
        error.cause,
      )
    : error;

/** Runs one keychain call on the binding's entry, with the env-variable hint on failure. */
async function onEntry<T>(
  binding: KeyBinding,
  call: (name: KeyStoreEntryName) => Promise<Result<T>>,
): Promise<Result<T>> {
  const name = apiKeyEntryName(binding);
  return name.ok ? mapErr(await call(name.value), withEnvHint) : name;
}

/** Stores an API key in the OS keychain (`KeyStorePort`), bound to the provider and endpoint. */
export const storeApiKey = (
  keyStore: KeyStorePort,
  binding: KeyBinding,
  key: ApiKey,
): Promise<Result<void>> => onEntry(binding, (name) => keyStore.set(name, key.reveal()));

/** Removes the API key stored for the provider and endpoint; true when there was one. */
export const deleteApiKey = (
  keyStore: KeyStorePort,
  binding: KeyBinding,
): Promise<Result<boolean>> => onEntry(binding, (name) => keyStore.delete(name));

/**
 * The API key stored for the provider and endpoint, or null when there is none; so a caller that
 * replaces it can put it back if a later step fails (#122).
 */
export async function readStoredApiKey(
  keyStore: KeyStorePort,
  binding: KeyBinding,
): Promise<Result<ApiKey | null>> {
  const stored = await onEntry(binding, (name) => keyStore.get(name));
  return andThen(stored, (value) => (value === null ? ok(null) : ApiKey.from(value)));
}

/**
 * A key the assessor gave for something other than a model: from its keychain entry or variable,
 * read by `keyFrom`, since a provider may give a key in more than one form.
 */
export async function readApiKey(
  source: Exclude<ApiKeySource, { from: "none" }>,
  entry: KeyStoreEntryName,
  deps: { readonly keyStore: KeyStorePort; readonly env: Environment },
  keyFrom: (text: string) => Result<ApiKey>,
): Promise<Result<ApiKey>> {
  if (source.from === "env") return readEnvironment(deps.env, source.variable, keyFrom);
  const stored = mapErr(await deps.keyStore.get(entry), withEnvHint);
  return andThen(stored, (value) => (value === null ? err(NO_ENTRY) : keyFrom(value)));
}

async function readKeychain(keyStore: KeyStorePort, binding: KeyBinding): Promise<Result<ApiKey>> {
  const stored = await readStoredApiKey(keyStore, binding);
  return andThen(stored, (key) => (key === null ? err(NO_STORED_KEY) : ok(key)));
}

export function readEnvironment(
  env: Environment,
  variable: string,
  keyFrom: (text: string) => Result<ApiKey> = ApiKey.from,
): Result<ApiKey> {
  const value = Object.hasOwn(env, variable) ? env[variable] : undefined;
  return value === undefined || value === "" ? err(NO_ENV_KEY) : keyFrom(value);
}

/**
 * Finds the API key for a configured endpoint where its `apiKey` source says (Amendment A1): the
 * OS keychain entry bound to the provider and endpoint (`apiKeyEntryName`), or the environment
 * variable named at run time. `none` gives null. A provider id with a pinned base URL is refused
 * for any other endpoint, whichever source it names. The key is returned only as a redacted
 * `ApiKey`; no error message ever holds it.
 */
export async function resolveApiKey(
  endpoint: ModelEndpoint,
  deps: { readonly keyStore: KeyStorePort; readonly env: Environment },
): Promise<Result<ApiKey | null>> {
  const source = ApiKeySource.safeParse(endpoint?.apiKey);
  const url = bindingUrl(endpoint);
  if (!source.success || url === null) return err(BAD_REQUEST);
  if (source.data.from === "none") return ok(null);
  if (!endpointIsPinnedBase(endpoint.provider, url)) return err(WRONG_HOST);
  return source.data.from === "keychain"
    ? readKeychain(deps.keyStore, endpoint)
    : readEnvironment(deps.env, source.data.variable);
}

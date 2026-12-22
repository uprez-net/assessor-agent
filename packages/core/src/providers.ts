import { ModelProvider } from "#src/constants.ts";

/**
 * Where each provider's base URL comes from (Amendment A1; decision 0002), defined once so the
 * engine's provider registry (`@aa/llm`), `aa init`, setup and the desktop app's wizard agree.
 * `pinned`: the provider is served only from this URL; any other is refused. `default`: a local
 * server's usual address, which the assessor may change. `user`: no default, the assessor gives
 * the URL (`openai-compatible`). Only `default` providers run on this machine or the LAN; the
 * rest are hosted.
 */
export type ProviderBase =
  | { readonly kind: "pinned"; readonly url: string }
  | { readonly kind: "default"; readonly url: string }
  | { readonly kind: "user" };

/** llama.cpp's `llama-server` on its own port: the local server offered first everywhere. */
export const DEFAULT_LOCAL_ENDPOINT = "http://127.0.0.1:8080/v1";

export const PROVIDER_BASES: Readonly<Record<ModelProvider, ProviderBase>> = Object.freeze({
  "llama-cpp": { kind: "default", url: DEFAULT_LOCAL_ENDPOINT },
  ollama: { kind: "default", url: "http://127.0.0.1:11434/v1" },
  vllm: { kind: "default", url: "http://127.0.0.1:8000/v1" },
  openai: { kind: "pinned", url: "https://api.openai.com/v1/" },
  anthropic: { kind: "pinned", url: "https://api.anthropic.com/v1/" },
  gemini: { kind: "pinned", url: "https://generativelanguage.googleapis.com/v1beta/openai/" },
  openrouter: { kind: "pinned", url: "https://openrouter.ai/api/v1/" },
  "vercel-gateway": { kind: "pinned", url: "https://ai-gateway.vercel.sh/v1/" },
  "openai-compatible": { kind: "user" },
});

/** The provider's own base URL: its usual or pinned address, or undefined when the assessor gives it. */
export const providerBaseUrl = (provider: ModelProvider): string | undefined => {
  const base = PROVIDER_BASES[provider];
  return base.kind === "user" ? undefined : base.url;
};

/** True for a model server on this machine or the LAN; false for a hosted provider. */
export const isLocalProvider = (provider: ModelProvider): boolean =>
  PROVIDER_BASES[provider].kind === "default";

/** The local model servers, in the registry's order. */
export const LOCAL_PROVIDERS: readonly ModelProvider[] =
  ModelProvider.options.filter(isLocalProvider);

/** The hosted providers (NC engagements only, behind the hosted consent), in order. */
export const HOSTED_PROVIDERS: readonly ModelProvider[] = ModelProvider.options.filter(
  (provider) => !isLocalProvider(provider),
);

/**
 * The hosted services served only from their own host (OpenAI, Anthropic, Gemini, OpenRouter,
 * the Vercel AI Gateway).
 * Setup lists them apart from the servers on this computer or the network, which include any
 * other OpenAI-compatible server at the address the assessor gives (#260).
 */
export const PINNED_PROVIDERS: readonly ModelProvider[] = ModelProvider.options.filter(
  (provider) => PROVIDER_BASES[provider].kind === "pinned",
);

/** The model servers that may run on this computer or the network: every provider not pinned. */
export const NETWORK_PROVIDERS: readonly ModelProvider[] = ModelProvider.options.filter(
  (provider) => PROVIDER_BASES[provider].kind !== "pinned",
);

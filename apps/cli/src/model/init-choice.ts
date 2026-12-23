import {
  type Classification,
  type ModelEndpoint,
  type ModelEndpointUrl,
  ModelName,
  ModelProvider,
  ok,
  type ProviderConfig,
  type Result,
} from "@aa/core";
import { checkEmbeddingsProvider, isHostedEndpoint, providerProfile } from "@aa/llm";
import {
  askModelChoice,
  type ChoiceDeps,
  listingKey,
  type ModelChoice,
  type ModelChoiceOptions,
} from "#src/model/choice.ts";
import { baselineConfig, withRole } from "#src/model/config.ts";
import { askHostedConsent, noEmbeddings, providerHint } from "#src/model/explain.ts";
import { askModel } from "#src/model/model-question.ts";
import type { Listing } from "#src/model/offered.ts";
import { type PreparedConfig, prepareConfig } from "#src/model/record.ts";

/** `aa init`'s model options: `--provider` and `--allow-hosted` with the shared choice options. */
export interface InitModelOptions extends ModelChoiceOptions {
  readonly provider?: ModelProvider | undefined;
  readonly allowHosted?: boolean | undefined;
}

/** What the init wizard already knows when it asks about the model. */
export interface InitModelContext extends ChoiceDeps {
  readonly classification: Classification;
  readonly endpoint: ModelEndpointUrl;
  readonly insecureLan: boolean;
}

const isLocal = (provider: ModelProvider) => providerProfile(provider).base.kind === "default";
const LOCAL = "local";
const SAME = "same";

const DECLINED =
  "aa: warning: the hosted provider was not allowed, so the local model server is kept\n";
const PROVIDER_HELP =
  "The chat model reads the evidence excerpts and drafts answers and proposals. The local model server keeps everything on this machine. A hosted provider sends excerpts to that service over the internet, so it is offered only for non-classified (NC) engagements. You can change this later: Ctrl-O in the app, or aa model set.";
const EMBEDDINGS_HELP =
  "Embeddings let search find evidence by meaning, not only by matching words. They need a model too: the same hosted provider (same key), or the local model server. Without a running local server, search falls back to matching words.";

/**
 * The provider `aa init` sets up for chat: `--provider`, else, at a terminal on an NC engagement
 * only, local (the default) or one of the hosted providers; else none (the local server).
 */
async function askProvider(
  options: InitModelOptions,
  context: InitModelContext,
): Promise<Result<ModelProvider | null>> {
  if (options.provider !== undefined) return ok(options.provider);
  if (!context.prompter.interactive || context.classification !== "NC") return ok(null);
  const hosted = ModelProvider.options.filter((provider) => !isLocal(provider));
  const picked = await context.prompter.select({
    message: "Chat model",
    help: PROVIDER_HELP,
    choices: [
      {
        value: LOCAL,
        label: "the local model server (default)",
        hint: `at ${context.endpoint}; nothing leaves this machine`,
      },
      ...hosted.map((provider) => ({
        value: provider,
        label: provider,
        hint: providerHint(provider),
      })),
    ],
    initialValue: LOCAL,
  });
  if (!picked.ok) return picked;
  return ok(picked.value === LOCAL ? null : ModelProvider.parse(picked.value));
}

/**
 * Whether a hosted provider is allowed: `--allow-hosted` (true), else, at a terminal, the
 * assessor's answer to what would be sent where; null when it was not asked (no terminal, or no
 * hosted URL known yet). Not allowed, the setup check refuses a hosted endpoint with exit 2.
 */
async function hostedConsent(
  provider: ModelProvider,
  options: InitModelOptions,
  context: InitModelContext,
): Promise<Result<boolean | null>> {
  if (options.allowHosted === true) return ok(true);
  const base = providerProfile(provider).base;
  const url = base.kind === "user" ? options.baseUrl : base.url;
  if (!context.prompter.interactive || url === undefined || !isHostedEndpoint(url)) {
    return ok(null);
  }
  return askHostedConsent(context.prompter, url);
}

/**
 * At a terminal, after a hosted chat model: the same provider for search embeddings (the model
 * picked from its list of embeddings models, its usual one first, the chat key reused), or the
 * local server (null). A provider with no embeddings (Anthropic) is said so in one line.
 */
async function askEmbeddings(
  chat: ModelChoice,
  listing: Listing,
  context: InitModelContext,
): Promise<Result<ModelEndpoint | null>> {
  const { endpoint } = chat;
  if (!isHostedEndpoint(endpoint.baseUrl)) return ok(null);
  if (!checkEmbeddingsProvider(endpoint.provider).ok) {
    context.warn(noEmbeddings(endpoint.provider));
    return ok(null);
  }
  const where = await context.prompter.select({
    message: "Search embeddings",
    help: EMBEDDINGS_HELP,
    choices: [
      {
        value: SAME,
        label: `${endpoint.provider} too`,
        hint: "the same key; excerpts are sent there",
      },
      { value: LOCAL, label: "the local model server", hint: `at ${context.endpoint}` },
    ],
    initialValue: SAME,
  });
  if (!where.ok || where.value === LOCAL) return where.ok ? ok(null) : where;
  const question = {
    endpoint,
    apiKey: listingKey(endpoint.apiKey, chat.typedKey, context.env),
    prompter: context.prompter,
    warn: context.warn,
  };
  const model = await askModel(question, undefined, { ...listing, role: "embeddings" });
  if (!model.ok) return model;
  // The chat model's facts are not the embeddings model's: only the endpoint and key are shared.
  const { provider, baseUrl, apiKey } = endpoint;
  return ok({
    provider,
    baseUrl,
    apiKey,
    model: ModelName.parse(model.value.name),
    ...(model.value.facts !== undefined && { facts: model.value.facts }),
  });
}

/**
 * The chat model `aa init` records (Amendment A1, A1-T4): null keeps the local server the wizard
 * asked for, with no entry; a chosen provider is checked like `aa model set` (a hosted one needs
 * `--allow-hosted`, or the assessor's yes at a terminal, and an NC engagement, else exit 2). A
 * hosted chat provider with embeddings may serve search embeddings too, if the assessor says so;
 * otherwise they stay on the local server. A local provider's base URL is the wizard's endpoint
 * unless `--base-url` gives another.
 */
export async function askInitModel(
  options: InitModelOptions,
  context: InitModelContext,
): Promise<Result<PreparedConfig | null>> {
  const provider = await askProvider(options, context);
  if (!provider.ok) return provider;
  if (provider.value === null) return ok(null);
  const consent = await hostedConsent(provider.value, options, context);
  if (!consent.ok) return consent;
  if (consent.value === false) {
    context.warn(DECLINED);
    return ok(null);
  }
  const allowHosted = consent.value === true;
  const baseUrl = options.baseUrl ?? (isLocal(provider.value) ? context.endpoint : undefined);
  const listing: Listing = {
    role: "chat",
    policy: {
      classification: context.classification,
      insecureLan: context.insecureLan,
      allowHosted,
    },
    env: context.env,
  };
  const choice = await askModelChoice(provider.value, { ...options, baseUrl }, context, listing);
  if (!choice.ok) return choice;
  const embeddings = context.prompter.interactive
    ? await askEmbeddings(choice.value, listing, context)
    : ok(null);
  if (!embeddings.ok) return embeddings;
  const baseline: ProviderConfig = baselineConfig(context.endpoint);
  const current =
    embeddings.value === null
      ? baseline
      : withRole(baseline, "embeddings", embeddings.value, allowHosted);
  return prepareConfig(current, "chat", choice.value, allowHosted, context);
}

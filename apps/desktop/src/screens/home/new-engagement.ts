import {
  ApiKeyEnvVar,
  type Classification,
  type GuiInitOptions,
  type IsmVersion,
  LOCAL_PROVIDERS,
  MIN_PASSPHRASE_LENGTH,
  ModelEndpointUrl,
  ModelName,
  ModelProvider,
  PROVIDER_BASES,
  providerBaseUrl,
} from "@aa/core";

/** The providers a classification may use: hosted ones only for NC (refused again by the engine). */
export const providersFor = (classification: Classification): readonly ModelProvider[] =>
  classification === "NC" ? ModelProvider.options : LOCAL_PROVIDERS;

/**
 * What the wizard asks about where the chat model runs, by the provider's kind (#256): a local
 * server's address, nothing for a pinned hosted provider (its host is fixed), or the base URL of
 * an OpenAI-compatible service.
 */
export type ProviderAsk = "local" | "pinned" | "baseUrl";

export const providerAsk = (provider: ModelProvider): ProviderAsk => {
  const kind = PROVIDER_BASES[provider].kind;
  return kind === "default" ? "local" : kind === "pinned" ? "pinned" : "baseUrl";
};

/** A pinned provider's fixed host, named in the note that replaces the address field. */
export const pinnedHost = (provider: ModelProvider): string | undefined => {
  const url = providerBaseUrl(provider);
  return url === undefined ? undefined : new URL(url).host;
};

/** The first provider a classification offers: the local server most assessors run. */
const FIRST_PROVIDER: ModelProvider = "llama-cpp";

/** What the wizard's form holds before it is sent. */
export interface NewEngagementForm {
  readonly name: string;
  readonly classification: Classification;
  /** The ISM release to pin; empty leaves it to the engine's question. */
  readonly ism: IsmVersion | "";
  readonly provider: ModelProvider;
  /** A local server's address; prefilled with the provider's usual one. */
  readonly endpoint: string;
  readonly insecureLan: boolean;
  /** An OpenAI-compatible service's base URL, sent as `--base-url`. */
  readonly baseUrl: string;
  /** Optional: the model's name; empty leaves it to the engine's question. */
  readonly model: string;
  /** Optional, hosted only: the variable that holds the API key; empty asks where it is. */
  readonly keyEnv: string;
  readonly passphrase: string;
  readonly repeat: string;
  readonly recovery: boolean;
}

export const EMPTY_FORM: NewEngagementForm = {
  name: "",
  classification: "OS",
  ism: "",
  provider: FIRST_PROVIDER,
  endpoint: providerBaseUrl(FIRST_PROVIDER) ?? "",
  insecureLan: false,
  baseUrl: "",
  model: "",
  keyEnv: "",
  passphrase: "",
  repeat: "",
  recovery: true,
};

/**
 * The form after the provider changes: a local server's usual address prefilled (an address the
 * assessor typed is kept while the provider stays local), and the fields that kind does not ask
 * for cleared, so nothing stale is sent.
 */
export function withProvider(form: NewEngagementForm, provider: ModelProvider): NewEngagementForm {
  const ask = providerAsk(provider);
  const typed = providerAsk(form.provider) === "local" && form.endpoint !== usualOf(form.provider);
  return {
    ...form,
    provider,
    endpoint: ask === "local" ? (typed ? form.endpoint : usualOf(provider)) : "",
    insecureLan: ask !== "pinned" && form.insecureLan,
    baseUrl: ask === "baseUrl" ? form.baseUrl : "",
    keyEnv: ask === "local" ? "" : form.keyEnv,
  };
}

const usualOf = (provider: ModelProvider): string => providerBaseUrl(provider) ?? "";

/** The form after the classification changes: a provider it no longer allows goes back to the first. */
export function withClassification(
  form: NewEngagementForm,
  classification: Classification,
): NewEngagementForm {
  const next = { ...form, classification };
  return providersFor(classification).includes(form.provider)
    ? next
    : withProvider(next, FIRST_PROVIDER);
}

/**
 * The form with the newest of `releases` where none is chosen: what the list shows is what is
 * sent, also when the engine lists its releases after the form opened (#304).
 */
export const withRelease = (
  form: NewEngagementForm,
  releases: readonly IsmVersion[],
): NewEngagementForm => ({ ...form, ism: form.ism || (releases.at(-1) ?? "") });

/** Why the form cannot be sent yet, by field; empty when it can. */
export function formProblems(
  form: NewEngagementForm,
): Partial<Record<keyof NewEngagementForm, string>> {
  const problems: Partial<Record<keyof NewEngagementForm, string>> = {};
  if (form.name.trim() === "") problems.name = "Give the engagement a name";
  if (!providersFor(form.classification).includes(form.provider))
    problems.provider = "Hosted providers are only for NC engagements";
  const ask = providerAsk(form.provider);
  if (ask === "local" && !ModelEndpointUrl.safeParse(form.endpoint.trim()).success)
    problems.endpoint = "An http(s) address with no user name, password, query or fragment";
  if (ask === "baseUrl") {
    if (form.baseUrl.trim() === "") problems.baseUrl = "Give the service's base URL";
    else if (!ModelEndpointUrl.safeParse(form.baseUrl.trim()).success)
      problems.baseUrl = "An http(s) address with no user name, password, query or fragment";
  }
  if (form.model.trim() !== "" && !ModelName.safeParse(form.model.trim()).success)
    problems.model = "A model name as the provider spells it, such as gpt-4.1-mini";
  if (form.keyEnv.trim() !== "") {
    const issue = ApiKeyEnvVar.safeParse(form.keyEnv.trim()).error?.issues[0]?.message;
    if (issue !== undefined) problems.keyEnv = issue;
  }
  if ([...form.passphrase.normalize("NFC")].length < MIN_PASSPHRASE_LENGTH)
    problems.passphrase = `At least ${MIN_PASSPHRASE_LENGTH} characters`;
  else if (form.repeat !== form.passphrase) problems.repeat = "The two passphrases differ";
  return problems;
}

/**
 * The `aa init` options the form sets: the provider, and only the address its kind needs (a
 * local server's endpoint, an OpenAI-compatible service's base URL, or nothing for a pinned
 * hosted provider). What it leaves open (the model unless named, the API key, the hosted
 * consent, and the ISM release when the engine bundles none) the engine asks next, with `aa init`'s own questions.
 */
export function initOptionsOf(form: NewEngagementForm): GuiInitOptions {
  const ask = providerAsk(form.provider);
  const model = form.model.trim();
  const keyEnv = form.keyEnv.trim();
  return {
    name: form.name.trim(),
    class: form.classification,
    ...(form.ism !== "" && { ism: form.ism }),
    provider: form.provider,
    ...(ask === "local" && { endpoint: form.endpoint.trim() }),
    ...(ask !== "pinned" && form.insecureLan && { insecureLan: true }),
    ...(ask === "baseUrl" && { baseUrl: form.baseUrl.trim() }),
    ...(model !== "" && { model }),
    ...(ask !== "local" && keyEnv !== "" && { keyEnv }),
    recovery: form.recovery,
  };
}

/**
 * The wizard's first form after setup (#260): the provider setup chose, with the address typed
 * for it (a local server's, or an OpenAI-compatible service's base URL). A provider only NC may
 * use starts the engagement at NC, which the assessor can still change.
 */
export function formFromSetup(start: {
  readonly provider?: ModelProvider | undefined;
  readonly endpoint?: string | undefined;
}): NewEngagementForm {
  const { provider, endpoint } = start;
  if (provider === undefined) return EMPTY_FORM;
  const base = LOCAL_PROVIDERS.includes(provider)
    ? EMPTY_FORM
    : withClassification(EMPTY_FORM, "NC");
  const form = withProvider(base, provider);
  const typed = endpoint?.trim() ?? "";
  if (typed === "") return form;
  const ask = providerAsk(provider);
  if (ask === "local") return { ...form, endpoint: typed };
  if (ask === "baseUrl") return { ...form, baseUrl: typed };
  return form;
}

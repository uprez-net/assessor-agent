import {
  type Classification,
  type GuiInitOptions,
  MIN_PASSPHRASE_LENGTH,
  ModelProvider,
} from "@aa/core";

/** The model servers that run on this machine or the LAN; the rest are hosted (Amendment A1). */
export const LOCAL_PROVIDERS: readonly ModelProvider[] = ["llama-cpp", "ollama", "vllm"];

/** The providers a classification may use: hosted ones only for NC (refused again by the engine). */
export const providersFor = (classification: Classification): readonly ModelProvider[] =>
  classification === "NC" ? ModelProvider.options : LOCAL_PROVIDERS;

/** The provider kept when the classification changes: none when it is not allowed any more. */
export const keptProvider = (
  classification: Classification,
  provider: ModelProvider | "",
): ModelProvider | "" =>
  provider !== "" && providersFor(classification).includes(provider) ? provider : "";

/** What the wizard's form holds before it is sent. */
export interface NewEngagementForm {
  readonly name: string;
  readonly classification: Classification;
  /** "" leaves the choice to the engine's own question. */
  readonly provider: ModelProvider | "";
  readonly endpoint: string;
  readonly insecureLan: boolean;
  readonly passphrase: string;
  readonly repeat: string;
  readonly recovery: boolean;
}

export const EMPTY_FORM: NewEngagementForm = {
  name: "",
  classification: "OS",
  provider: "",
  endpoint: "",
  insecureLan: false,
  passphrase: "",
  repeat: "",
  recovery: true,
};

/** Why the form cannot be sent yet, by field; empty when it can. */
export function formProblems(
  form: NewEngagementForm,
): Partial<Record<keyof NewEngagementForm, string>> {
  const problems: Partial<Record<keyof NewEngagementForm, string>> = {};
  if (form.name.trim() === "") problems.name = "Give the engagement a name";
  if (form.provider !== "" && !providersFor(form.classification).includes(form.provider))
    problems.provider = "Hosted providers are only for NC engagements";
  if ([...form.passphrase.normalize("NFC")].length < MIN_PASSPHRASE_LENGTH)
    problems.passphrase = `At least ${MIN_PASSPHRASE_LENGTH} characters`;
  else if (form.repeat !== form.passphrase) problems.repeat = "The two passphrases differ";
  return problems;
}

/**
 * The `aa init` options the form sets. What it leaves open (the ISM release, a model, the API
 * key, the hosted consent) the engine asks next, with `aa init`'s own questions.
 */
export const initOptionsOf = (form: NewEngagementForm): GuiInitOptions => ({
  name: form.name.trim(),
  class: form.classification,
  ...(form.endpoint.trim() !== "" && { endpoint: form.endpoint.trim() }),
  ...(form.insecureLan && { insecureLan: true }),
  ...(form.provider !== "" && { provider: form.provider }),
  recovery: form.recovery,
});

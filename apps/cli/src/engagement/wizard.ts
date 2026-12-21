import type { AssetReader } from "@aa/assets";
import { bundledVersions } from "@aa/controls";
import {
  type AaError,
  aaError,
  type Classification,
  DEFAULT_LOCAL_ENDPOINT,
  Engagement,
  err,
  IsmVersion,
  isLocalProvider,
  ModelEndpointUrl,
  ok,
  type Result,
} from "@aa/core";
import { checkHostedEndpoint, classifyEndpoint } from "@aa/llm";
import {
  CLASSIFICATION_CHOICES,
  CLASSIFICATION_HELP,
  ENDPOINT_HELP,
  ISM_HELP,
  NAME_HELP,
  RECOVERY_HELP,
} from "@aa/ui/pure";
import type { InitAnswers } from "#src/engagement/create.ts";
import { readPassphrase, type SecretDeps } from "#src/engagement/secrets.ts";
import { askInitModel, type InitModelOptions } from "#src/model/init-choice.ts";
import type { PreparedConfig } from "#src/model/record.ts";

/** The wizard's question about a recovery key, so a front end that already asked can answer it. */
export const RECOVERY_PROMPT = "Make a recovery key (recommended)?";

/** The local model server the wizard offers first: llama.cpp's `llama-server` on its own port. */
export const DEFAULT_ENDPOINT = DEFAULT_LOCAL_ENDPOINT;

/** What `aa init` was given as options; the wizard asks for the rest at a terminal. */
export interface InitOptions extends InitModelOptions {
  readonly name?: string | undefined;
  readonly class?: Classification | undefined;
  readonly ism?: IsmVersion | undefined;
  readonly endpoint?: string | undefined;
  /** False with `--no-recovery`; the wizard asks only when it is not false. */
  readonly recovery: boolean;
  /** `--insecure-lan`: allows plain http to a LAN host; the choice is audited. */
  readonly insecureLan?: boolean | undefined;
}

export interface WizardDeps extends SecretDeps {
  readonly assets: AssetReader;
}

const BAD_NAME = aaError("USER_INVALID_ARGUMENT", "The name must have 1 to 200 characters");
const BAD_ENDPOINT = aaError(
  "USER_INVALID_ARGUMENT",
  "The endpoint must be an http(s) base URL with no user name, password, query or fragment",
);
const needs = (option: string): AaError =>
  aaError("USER_INVALID_ARGUMENT", `${option} is required when there is no terminal to ask on`);

const nameProblem = (name: string): string | undefined =>
  Engagement.shape.name.safeParse(name.trim()).success ? undefined : BAD_NAME.message;

/** The given value, else the answer at the terminal, else the default or `missing`. */
async function answer<T>(
  given: T | undefined,
  deps: WizardDeps,
  ask: () => Promise<Result<T>>,
  fallback: Result<T>,
): Promise<Result<T>> {
  if (given !== undefined) return ok(given);
  return deps.prompter.interactive ? ask() : fallback;
}

async function askName(options: InitOptions, deps: WizardDeps): Promise<Result<string>> {
  const name = await answer(
    options.name,
    deps,
    () =>
      deps.prompter.text({
        message: "Engagement name (kept encrypted)",
        help: NAME_HELP,
        validate: nameProblem,
      }),
    err(needs("--name")),
  );
  if (!name.ok) return name;
  return nameProblem(name.value) === undefined ? ok(name.value.trim()) : err(BAD_NAME);
}

const NO_RELEASE = aaError(
  "USER_INVALID_ARGUMENT",
  "This build bundles no ISM release (issue #21): give the release to pin with --ism",
);
const notBundled = (version: IsmVersion) =>
  `aa: warning: this build does not bundle ISM ${version}; aa controls list needs a build that does\n`;

const BAD_ISM = aaError("USER_INVALID_ARGUMENT", "The ISM release must be YYYY.MM or YYYY.MM.DD");
const ismProblem = (text: string): string | undefined =>
  IsmVersion.safeParse(text).success ? undefined : BAD_ISM.message;

/**
 * The ISM release to pin (FR-3): one of the bundled releases, newest first; or, as an option or
 * when the build bundles none (issue #21), any well-formed release, with a warning that this
 * build cannot list its controls. The pin is never changed afterwards.
 */
async function askIsmVersion(options: InitOptions, deps: WizardDeps): Promise<Result<IsmVersion>> {
  const versions = bundledVersions(deps.assets);
  if (!versions.ok) return versions;
  const newest = versions.value.at(-1);
  const choices = versions.value.toReversed().map((version) => ({
    value: version,
    label: version === newest ? `${version} (newest)` : version,
  }));
  const ask = (): Promise<Result<string>> =>
    newest === undefined
      ? deps.prompter.text({
          message: "ISM release to pin (YYYY.MM)",
          help: ISM_HELP,
          validate: ismProblem,
        })
      : deps.prompter.select({
          message: "ISM release to pin",
          help: ISM_HELP,
          choices,
          initialValue: newest,
        });
  const picked = await answer<string>(
    options.ism,
    deps,
    ask,
    newest === undefined ? err(NO_RELEASE) : ok(newest),
  );
  if (!picked.ok) return picked;
  const version = IsmVersion.safeParse(picked.value);
  if (!version.success) return err(BAD_ISM);
  if (!versions.value.includes(version.data)) deps.warn(notBundled(version.data));
  return ok(version.data);
}

const NEEDS_TLS = aaError(
  "SECURITY_ENDPOINT_NOT_ALLOWED",
  "Plain http is only for a model server on this machine: use https, or pass --insecure-lan to send to a LAN host unencrypted",
);
const INSECURE_LAN_WARNING =
  "aa: warning: --insecure-lan: prompts and evidence go to the model server unencrypted over the LAN; this choice is recorded in the audit log\n";

/**
 * TLS for any host but this machine (BUILD-SPEC, `packages/llm` contract): plain http to a LAN
 * host needs `--insecure-lan`, with a warning, and the choice is audited at creation. True when
 * the endpoint uses that allowance (plain http, not loopback); `--insecure-lan` given for https or
 * loopback allows nothing, so it is not recorded as used.
 */
function checkTransport(
  url: ModelEndpointUrl,
  insecureLan: boolean,
  deps: WizardDeps,
): Result<boolean> {
  if (new URL(url).protocol === "https:" || classifyEndpoint(url) === "loopback") return ok(false);
  if (!insecureLan) return err(NEEDS_TLS);
  deps.warn(INSECURE_LAN_WARNING);
  return ok(true);
}

/** The endpoint, and whether it is plain http to a LAN host that `--insecure-lan` allowed. */
interface EndpointAnswer {
  readonly endpoint: ModelEndpointUrl;
  readonly insecureLan: boolean;
}

/**
 * True when `--provider` names a hosted provider (pinned, or `openai-compatible` with its own
 * `--base-url`) and no `--endpoint` was given: the chat model needs no local server address, so
 * none is asked (#256). The default local endpoint is kept, for search embeddings on this machine.
 */
const needsNoServer = (options: InitOptions): boolean =>
  options.endpoint === undefined &&
  options.provider !== undefined &&
  !isLocalProvider(options.provider);

/** The endpoint, parsed and passed through the hosted-provider gate (Amendment A1) and TLS. */
async function askEndpoint(
  options: InitOptions,
  classification: Classification,
  deps: WizardDeps,
): Promise<Result<EndpointAnswer>> {
  const text = needsNoServer(options)
    ? ok(DEFAULT_ENDPOINT)
    : await answer(
        options.endpoint,
        deps,
        () =>
          deps.prompter.text({
            message: "Model server base URL",
            help: ENDPOINT_HELP,
            defaultValue: DEFAULT_ENDPOINT,
          }),
        ok(DEFAULT_ENDPOINT),
      );
  if (!text.ok) return text;
  const url = ModelEndpointUrl.safeParse(text.value);
  if (!url.success) return err(BAD_ENDPOINT);
  // The local server; a hosted chat provider is chosen after this (askInitModel).
  const gate = checkHostedEndpoint({ classification, allowHosted: false }, url.data);
  if (!gate.ok) return gate;
  const transport = checkTransport(url.data, options.insecureLan === true, deps);
  return transport.ok ? ok({ endpoint: url.data, insecureLan: transport.value }) : transport;
}

/**
 * Whether the engagement records `--insecure-lan` as used: by the local server, or by a model's
 * own base URL (an OpenAI-compatible service, or a local provider given `--base-url`) when that is
 * plain http to a LAN host, so later model calls are allowed it and the choice is audited.
 */
function usesInsecureLan(
  answer: EndpointAnswer,
  model: PreparedConfig | null,
  options: InitOptions,
  deps: WizardDeps,
): Result<boolean> {
  if (answer.insecureLan) return ok(true);
  const urls = new Set([model?.config.chat.baseUrl, model?.config.embeddings.baseUrl]);
  urls.delete(answer.endpoint);
  let used = false;
  for (const url of urls) {
    if (url === undefined) continue;
    const transport = checkTransport(url, options.insecureLan === true, deps);
    if (!transport.ok) return transport;
    used ||= transport.value;
  }
  return ok(used);
}

/**
 * The `aa init` wizard (FR-1): name, classification, ISM release, model endpoint, chat model
 * (local, or hosted on NC only; Amendment A1), passphrase and recovery key, in that order. Each comes from its option when given, else is asked at a
 * terminal; with no terminal, the name and the classification are required (and the ISM release
 * while no release is bundled), the newest bundled ISM release and the local endpoint are the
 * defaults, a recovery key is made, and the passphrase is read from `AA_PASSPHRASE_FILE`.
 */
export async function askInitAnswers(
  options: InitOptions,
  deps: WizardDeps,
): Promise<Result<InitAnswers>> {
  const name = await askName(options, deps);
  if (!name.ok) return name;
  const classification = await answer(
    options.class,
    deps,
    () =>
      deps.prompter.select({
        message: "System classification",
        help: CLASSIFICATION_HELP,
        choices: CLASSIFICATION_CHOICES,
      }),
    err(needs("--class")),
  );
  if (!classification.ok) return classification;
  const ismVersion = await askIsmVersion(options, deps);
  if (!ismVersion.ok) return ismVersion;
  const endpoint = await askEndpoint(options, classification.value, deps);
  if (!endpoint.ok) return endpoint;
  // The model's own base URL may be plain http to a LAN host too: `--insecure-lan` as given
  // allows it there, and whether it was used is worked out after.
  const model = await askInitModel(options, {
    ...deps,
    ...endpoint.value,
    insecureLan: options.insecureLan === true,
    classification: classification.value,
  });
  if (!model.ok) return model;
  const insecureLan = usesInsecureLan(endpoint.value, model.value, options, deps);
  if (!insecureLan.ok) return insecureLan;
  const passphrase = await readPassphrase(deps, "new");
  if (!passphrase.ok) return passphrase;
  const recovery = await answer(
    options.recovery ? undefined : false,
    deps,
    () => deps.prompter.confirm({ message: RECOVERY_PROMPT, help: RECOVERY_HELP }),
    ok(true),
  );
  if (!recovery.ok) return recovery;
  return ok({
    name: name.value,
    classification: classification.value,
    ismVersion: ismVersion.value,
    ...endpoint.value,
    insecureLan: insecureLan.value,
    model: model.value,
    passphrase: passphrase.value,
    recovery: recovery.value,
  });
}

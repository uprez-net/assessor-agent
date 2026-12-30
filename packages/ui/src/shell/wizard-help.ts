import {
  CLASSIFICATION_MARKING,
  Classification,
  type IsmVersion,
  type ModelProvider,
} from "@aa/core";

/**
 * What each `aa init` question means, shown under it at a terminal, in the terminal app and in
 * the desktop app's new engagement wizard, so a first engagement can be set up without the manual
 * open. One copy for every front end.
 */

export const NAME_HELP =
  "A label you will recognise, such as the system or client name. It is stored encrypted, and the engagement list shows only its id.";

export const CLASSIFICATION_HELP =
  "The highest classification of the information in the system you are assessing. It decides which ISM controls apply and where the AI model may run: hosted AI providers are allowed only for NC. It cannot be changed later.";

/** What the classification allows of the model, beside its marking. */
const MODEL_RULE: Readonly<Record<Classification, string>> = {
  NC: "local or hosted AI models",
  OS: "local AI models only",
  P: "local AI models only",
  S: "local AI models only",
  TS: "local AI models only",
};

export const CLASSIFICATION_CHOICES = Classification.options.map((value) => ({
  value,
  label: `${value}: ${CLASSIFICATION_MARKING[value]}`,
  hint: MODEL_RULE[value],
}));

export const ISM_HELP =
  "The release of the Information Security Manual whose controls this engagement assesses. The newest is usually right. It is pinned: it cannot be changed later.";

/**
 * The ISM releases to choose from, newest first with the newest marked, wherever one is asked
 * (#304). `releases` is in release order, as `bundledVersions` gives them.
 */
export const releaseChoices = (releases: readonly IsmVersion[]) =>
  releases.toReversed().map((value, index) => ({
    value,
    label: index === 0 ? `${value} (newest)` : value,
  }));

/** What a local model server's address is, wherever it is asked. */
const LOCAL_SERVER =
  "The address of the AI model server on this machine or your network (llama.cpp's llama-server, Ollama or vLLM).";

/** At a terminal, the address is asked before the chat model, so a hosted choice keeps the default. */
export const ENDPOINT_HELP = `${LOCAL_SERVER} If you will use a hosted provider instead (NC only, offered next), keep the default.`;

/** In the desktop wizard, the address is asked only after a local provider is chosen (#256). */
export const LOCAL_SERVER_HELP = `${LOCAL_SERVER} The provider's usual address is filled in; change it only if your server listens elsewhere.`;

/** Why a hosted provider asks for no address: it is served only from its own host (#256). */
export const hostedProviderNote = (host: string): string =>
  `Served only from ${host}, so no address is needed. NC engagements only: you are asked to agree before anything is sent, and your agreement is recorded in the audit log.`;

/** What the chat provider choice means, beside it in the desktop wizard and in setup. */
export const PROVIDER_HELP =
  "Which AI service runs the chat model. A model server on this computer or your network keeps everything here. A hosted service is on the internet: it is offered only for NC engagements, and only after you agree.";

/** The model name question's help. */
export const MODEL_HELP =
  "The model's name exactly as the provider spells it (its model list or documentation has it). You can change it later: Ctrl-O in the app, or aa model set.";

/** The help of a model chosen from the provider's own list (#267). */
export const MODEL_LIST_HELP =
  "The models the provider lists for this role, with each one's context window. A long list is filtered as you type; choose Other… for a name the list does not show. You can change it later: Ctrl-O in the app, or aa model set.";

/** The base URL question's help (asked only for a server aa has no address for). */
export const BASE_URL_HELP =
  "The address of the server's OpenAI-compatible API, usually ending in /v1, for example http://127.0.0.1:8080/v1.";

/** The key variable's help, where it can be named up front (`--key-env`). */
export const KEY_ENV_HELP =
  "The environment variable that holds the API key, read each time a model is called. Leave it empty to be asked where the key is; the key itself is never typed here.";

export const RECOVERY_HELP =
  "A one-time code that opens the engagement if the passphrase is lost. It is shown once, after the engagement is made: write it down and keep it offline.";

/** Each provider's name and one plain sentence, on the desktop setup's provider cards (#260). */
export const PROVIDER_CARDS: Readonly<
  Record<ModelProvider, { readonly name: string; readonly description: string }>
> = {
  "llama-cpp": {
    name: "llama.cpp",
    description:
      "llama-server on this computer or your network. The usual choice, and the default.",
  },
  ollama: { name: "Ollama", description: "An Ollama server on this computer or your network." },
  vllm: {
    name: "vLLM",
    description: "A vLLM server, usually on a Linux GPU machine on your network.",
  },
  "openai-compatible": {
    name: "Other OpenAI-compatible server",
    description: "Any server with an OpenAI-compatible API, at the base URL you give.",
  },
  openai: { name: "OpenAI", description: "OpenAI's hosted models, on the internet." },
  anthropic: {
    name: "Anthropic",
    description: "Anthropic's hosted Claude models, on the internet.",
  },
  gemini: { name: "Gemini", description: "Google's hosted Gemini models, on the internet." },
  openrouter: {
    name: "OpenRouter",
    description: "Hosted models from many companies through OpenRouter, on the internet.",
  },
  "vercel-gateway": {
    name: "Vercel AI Gateway",
    description: "Hosted models from many companies through Vercel's AI Gateway, on the internet.",
  },
};

/** What setup does with a hosted service (#260): nothing is contacted and no key is held. */
export const HOSTED_SETUP_NOTE =
  "Needs no server address. Setup does not contact it: you choose it when you create an NC engagement, and its API key is asked for then.";

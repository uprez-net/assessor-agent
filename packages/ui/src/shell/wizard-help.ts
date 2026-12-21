import { CLASSIFICATION_MARKING, Classification } from "@aa/core";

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

/** The base URL question's help (asked only for a server aa has no address for). */
export const BASE_URL_HELP =
  "The address of the server's OpenAI-compatible API, usually ending in /v1, for example http://127.0.0.1:8080/v1.";

/** The key variable's help, where it can be named up front (`--key-env`). */
export const KEY_ENV_HELP =
  "The environment variable that holds the API key, read each time a model is called. Leave it empty to be asked where the key is; the key itself is never typed here.";

export const RECOVERY_HELP =
  "A one-time code that opens the engagement if the passphrase is lost. It is shown once, after the engagement is made: write it down and keep it offline.";

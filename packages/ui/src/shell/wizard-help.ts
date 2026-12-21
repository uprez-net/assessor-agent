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

export const ENDPOINT_HELP =
  "The address of the AI model server on this machine or your network (llama.cpp's llama-server, Ollama or vLLM). If you will use a hosted provider instead (NC only, offered next), keep the default.";

export const RECOVERY_HELP =
  "A one-time code that opens the engagement if the passphrase is lost. It is shown once, after the engagement is made: write it down and keep it offline.";

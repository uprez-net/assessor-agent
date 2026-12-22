import type { ModelProvider, Result } from "@aa/core";
import { providerProfile } from "@aa/llm";
import type { Prompter } from "#src/prompt/prompter.ts";

/**
 * The words that explain a model choice wherever one is made: the setup wizard, `aa model set` at
 * a terminal and the app's model dropdown. One definition each, so they say the same thing.
 */

/** What each provider is, beside its name in a list. */
export function providerHint(provider: ModelProvider): string {
  const profile = providerProfile(provider);
  if (profile.base.kind === "default") return `local server at ${profile.base.url}`;
  if (profile.base.kind === "user") return "any OpenAI-compatible server, at your base URL";
  const key = profile.keyVariable === null ? "" : `, key in ${profile.keyVariable}`;
  return `hosted${key}`;
}

/** The one line said when a hosted chat provider serves no embeddings models (Anthropic). */
export const noEmbeddings = (provider: ModelProvider): string =>
  `aa: ${provider} serves no embeddings models, so search embeddings stay on the local model server (or matching words when it is not running); aa model set embeddings changes this\n`;

/**
 * The assessor's yes to a hosted endpoint, as `--allow-hosted` gives it: what leaves the machine,
 * to whom, and that the choice is audited. No is the default. The classification gate is the
 * caller's, before this is asked: an OS, P, S or TS engagement is refused, never asked.
 */
export const askHostedConsent = (prompter: Prompter, baseUrl: string): Promise<Result<boolean>> => {
  const host = new URL(baseUrl).host;
  return prompter.confirm({
    message: `Allow the hosted service ${host} for this engagement?`,
    help: `Your questions and the evidence excerpts that answer them would be sent to ${host} over the internet. Hosted providers are allowed only for non-classified (NC) engagements. Yes is the same as --allow-hosted and is recorded in the audit log.`,
    initialValue: false,
    danger: true,
  });
};

/** The model name and base URL questions' help: one copy in `@aa/ui`, shared with the app. */
export { BASE_URL_HELP, MODEL_HELP, MODEL_LIST_HELP } from "@aa/ui/pure";

/** Why the key question is asked, and what each answer means. */
export const KEY_HELP =
  "The provider needs an API key. aa never writes the key to its files or logs: it reads it from an environment variable each time it calls the model, or from your OS keychain.";

/** The variable question's help: how to set it so aa finds it. */
export const keyVariableHelp = (variable: string): string =>
  `Set it in the shell you start aa from, for example: export ${variable}=<your key>. Only the variable's name is recorded.`;

/** The warning when the named variable is not set where aa runs now. */
export const keyVariableUnset = (variable: string): string =>
  `aa: warning: ${variable} is not set in this shell: set it (export ${variable}=<your key>) before aa calls the model, or the calls will fail\n`;

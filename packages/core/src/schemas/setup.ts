import { z } from "zod";
import { ModelProvider } from "#src/constants.ts";
import { ModelEndpointUrl, ModelName } from "#src/schemas/model-provider.ts";

/** The steps of `aa setup` (P13-T2), in the order the guided screen shows them. */
export const SetupStep = z.enum(["welcome", "server", "models", "keychain", "check", "summary"]);
export type SetupStep = z.infer<typeof SetupStep>;

/** Each setup step's title on screen, the same in the terminal and desktop apps. */
export const SETUP_STEP_TITLES: Readonly<Record<SetupStep, string>> = {
  welcome: "Welcome",
  server: "Model server",
  models: "Models per role",
  keychain: "OS keychain",
  check: "Check the installation",
  summary: "Summary",
};

/**
 * The answers `aa setup` works from: its flags, or the JSON file `--from` names, for silent
 * installs. Setup stores none of them; it checks them and prints the `aa init` and `aa model set`
 * commands that record them for an engagement (decision 0009). Every field may be left out: the
 * provider defaults to llama.cpp and the endpoint to the provider's usual local address.
 */
export const SetupAnswers = z.strictObject({
  provider: ModelProvider.optional(),
  endpoint: ModelEndpointUrl.optional(),
  chatModel: ModelName.optional(),
  embeddingsModel: ModelName.optional(),
});
export type SetupAnswers = z.infer<typeof SetupAnswers>;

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

/**
 * The moves offered after each setup step, as the values of its choice (#260): the terminal shows
 * them as a list, the desktop app as buttons in the step's footer. Esc (no answer) goes back.
 */
export const SETUP_MOVES = {
  continue: "continue",
  again: "again",
  back: "back",
  leave: "leave",
  create: "create",
} as const;

/** The title of the question that ends setup, on its summary page. */
export const SETUP_DONE_TITLE = "Setup is done";

/**
 * The titles of the questions setup asks before a step has written anything, so that the
 * desktop app can name the step a question belongs to (#260). A model question's title may add
 * words after these ("(3 offered)", "(leave empty to choose later)").
 */
export const SETUP_QUESTION_TITLES = {
  provider: "Model server",
  serverAddress: "Base URL of the server",
  chatModel: "Chat model",
  embeddingsModel: "Embeddings model",
} as const;

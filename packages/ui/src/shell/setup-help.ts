import type { ModelProvider, SetupStep } from "@aa/core";

/**
 * What to do when a setup check does not pass (#260), beside its result in the desktop app. The
 * guides named are the ones the install folder ships (MODEL-SETUP.md is docs/model-setup.md).
 */

/** The section of MODEL-SETUP.md that starts each local server. */
const SERVER_SECTION: Partial<Record<ModelProvider, string>> = {
  "llama-cpp": "llama.cpp llama-server",
  ollama: "Ollama",
  vllm: "vLLM",
};

/** Where the guide explains starting this provider's server. */
export const serverGuide = (provider: ModelProvider | undefined): string =>
  `MODEL-SETUP.md in the install folder, section "${
    (provider === undefined ? undefined : SERVER_SECTION[provider]) ?? "Connecting aa"
  }"`;

/** The next step after a check that failed or needs attention, by step. */
export const setupNextStep = (
  step: SetupStep,
  provider: ModelProvider | undefined,
): string | undefined => {
  switch (step) {
    case "server":
      return `Start the model server and load a model (see ${serverGuide(provider)}), then choose Check again. You can also go on and set it up later.`;
    case "keychain":
      return 'aa keeps each engagement\'s key in the OS keychain. Unlock or set up the keychain (see INSTALL.md, section "4. Verify the install"), then choose Check again.';
    case "check":
      return "Each failed check above names the guide that fixes it. Fix it, then choose Check again.";
    default:
      return undefined;
  }
};

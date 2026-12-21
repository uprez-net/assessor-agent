import { ActionScreen } from "#src/screens/ActionScreen.tsx";

/**
 * Models and API keys (P14-T7): the models in force for chat and embeddings (provider, model,
 * base URL and where the key lives, never the key), changing them with `aa model set`'s own
 * questions, the tiny synthetic test call, forgetting a keychain key (audited), and the
 * recommended models per hardware tier. Hosted providers are offered on NC engagements only,
 * after the consent that equals `--allow-hosted`; the engine refuses them again for OS and above.
 */
export function ModelsScreen() {
  return (
    <ActionScreen
      label="Models"
      choices={[
        {
          id: "model-list",
          label: "In force",
          autoRun: true,
          intro: "The chat and embeddings models this engagement uses. Keys are never shown.",
        },
        {
          id: "models",
          label: "Change",
          intro: (
            <>
              Choose the role, the provider and a model the server lists, or type a name. An API key
              goes either to the OS keychain (sent once to the engine, never kept by the app) or is
              read from an environment variable you name. Apps started from the desktop often do not
              see variables set in a shell profile, on macOS and Linux above all: set it where your
              desktop session reads it, or use the keychain.
            </>
          ),
          submitLabel: "Choose a model",
        },
        {
          id: "model-test",
          label: "Test",
          intro:
            "Sends one tiny synthetic prompt, no evidence, and shows the latency and the model the server reports.",
        },
        {
          id: "model-forget-key",
          label: "Forget key",
          intro: "Removes the API key the OS keychain holds for a role's provider. Audited.",
        },
        {
          id: "model-defaults",
          label: "Recommended",
          autoRun: true,
          intro: "The recommended model and prompt per hardware tier, and why.",
        },
      ]}
    />
  );
}

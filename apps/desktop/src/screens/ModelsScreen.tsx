import { useState } from "react";
import { Badge } from "#src/kit/Badge.tsx";
import { Card } from "#src/kit/Card.tsx";
import { InfoButton } from "#src/kit/Help.tsx";
import { Icon } from "#src/kit/icons.tsx";
import { ActionScreen, type ChosenTab } from "#src/screens/ActionScreen.tsx";
import { useAppState } from "#src/shell/context.ts";

/** The two roles a model plays, as the header names them. */
const ROLES = [
  { role: "chat", title: "Chat model", what: "Answers questions and drafts proposals." },
  {
    role: "embeddings",
    title: "Embeddings model",
    what: "Turns evidence into numbers for search by meaning.",
  },
] as const;

/**
 * Models and API keys (P14-T7, #260): a card per role first, with the model in force (hosted ones
 * marked in words) and Change and Forget key, plus Test on the chat card; then the tabs: the
 * models in force (provider, model, base URL and where the key lives, never the key), changing
 * them with `aa model set`'s own
 * questions, the tiny synthetic test call, forgetting a keychain key (audited), and the
 * recommended models per hardware tier. Hosted providers are offered on NC engagements only,
 * after the consent that equals `--allow-hosted`; the engine refuses them again for OS and above.
 */
export function ModelsScreen() {
  const segments = useAppState((state) => state.segments);
  const [tab, setTab] = useState<ChosenTab>({ id: "model-list" });
  return (
    <>
      <section className="cards" aria-label="Models in use">
        {ROLES.map(({ role, title, what }) => {
          const segment = segments.find((s) => s.label === role);
          const hosted = segment?.tone === "warning";
          return (
            <Card
              key={role}
              title={title}
              icon={hosted ? "hosted" : "local"}
              description={what}
              actions={
                <>
                  <button
                    type="button"
                    className="button button-quiet"
                    onClick={() => setTab({ id: "models" })}
                  >
                    <Icon name="edit" />
                    Change<span className="visually-hidden"> the {title.toLowerCase()}</span>
                  </button>
                  {role === "chat" && (
                    <button
                      type="button"
                      className="button button-quiet"
                      onClick={() => setTab({ id: "model-test" })}
                    >
                      <Icon name="verify" />
                      Test<span className="visually-hidden"> the chat model</span>
                    </button>
                  )}
                  <button
                    type="button"
                    className="button button-quiet"
                    onClick={() => setTab({ id: "model-forget-key", initial: { role } })}
                  >
                    <Icon name="key" />
                    Forget key<span className="visually-hidden"> of the {title.toLowerCase()}</span>
                  </button>
                </>
              }
            >
              <p className="card-text">
                {segment === undefined ? "Open an engagement to see it." : segment.value}{" "}
                {hosted && (
                  <Badge tone="warning" icon="hosted">
                    Hosted
                  </Badge>
                )}
                {role === "embeddings" && <InfoButton topic="embeddings" term="embeddings" />}
              </p>
            </Card>
          );
        })}
      </section>
      <ActionScreen
        label="Models"
        tab={tab}
        onTab={setTab}
        choices={[
          {
            id: "model-list",
            label: "In force",
            icon: "models",
            autoRun: true,
            intro: "The chat and embeddings models this engagement uses. Keys are never shown.",
          },
          {
            id: "models",
            label: "Change",
            icon: "edit",
            intro: (
              <>
                Choose the role, the provider and a model the server lists, or type a name. An API
                key goes either to the OS keychain (sent once to the engine, never kept by the app)
                or is read from an environment variable you name. Apps started from the desktop
                often do not see variables set in a shell profile, on macOS and Linux above all: set
                it where your desktop session reads it, or use the keychain.
              </>
            ),
            submitLabel: "Choose a model",
          },
          {
            id: "model-test",
            label: "Test",
            icon: "verify",
            intro:
              "Sends one tiny synthetic prompt, no evidence, and shows the latency and the model the server reports.",
          },
          {
            id: "model-forget-key",
            label: "Forget key",
            icon: "key",
            intro: "Removes the API key the OS keychain holds for a role's provider. Audited.",
          },
          {
            id: "model-defaults",
            label: "Recommended",
            icon: "info",
            autoRun: true,
            intro: "The recommended model and prompt per hardware tier, and why.",
          },
        ]}
      />
    </>
  );
}

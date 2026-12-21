import type { GuiPromptAnswer } from "@aa/core";
import { type ModelProvider, NETWORK_PROVIDERS, PINNED_PROVIDERS } from "@aa/core";
import { HOSTED_SETUP_NOTE, PROVIDER_CARDS, PROVIDER_HELP } from "@aa/ui/pure";
import { useState } from "react";
import { Icon } from "#src/kit/icons.tsx";
import type { PromptDialogProps } from "#src/kit/PromptDialog.tsx";

/** The two groups of cards, with the providers the flow offers in each, in its order. */
export const providerGroups = (offered: readonly string[]) =>
  [
    {
      id: "network",
      title: "On this computer or your network",
      providers: NETWORK_PROVIDERS.filter((provider) => offered.includes(provider)),
    },
    {
      id: "hosted",
      title: "Hosted services, NC engagements only",
      providers: PINNED_PROVIDERS.filter((provider) => offered.includes(provider)),
    },
  ].filter((group) => group.providers.length > 0);

interface ProviderCardsProps extends PromptDialogProps {
  /** Told which provider was chosen, so the summary can open the wizard with it. */
  readonly onPicked: (provider: ModelProvider) => void;
}

/**
 * The model server question as cards (#260): servers on this computer or the network, then the
 * hosted services, each with a sentence and an icon. A hosted card says that setup will not
 * contact it. Continue answers the flow's question; Back (or Esc) returns a step.
 */
export function ProviderCards({ prompt, onAnswer, onPicked }: ProviderCardsProps) {
  const offered = (prompt.choices ?? []).map((choice) => choice.value);
  const [picked, setPicked] = useState(
    typeof prompt.initial === "string" ? prompt.initial : (offered[0] ?? ""),
  );
  return (
    <form
      className="form"
      onSubmit={(event) => {
        event.preventDefault();
        onPicked(picked as ModelProvider);
        onAnswer({ ok: true, value: picked } satisfies GuiPromptAnswer);
      }}
    >
      <p className="field-hint">{PROVIDER_HELP}</p>
      {providerGroups(offered).map((group) => (
        <fieldset key={group.id} className={`provider-group provider-${group.id}`}>
          <legend className="panel-title">
            <Icon name={group.id === "hosted" ? "hosted" : "local"} />
            {group.title}
          </legend>
          <div className="provider-cards">
            {group.providers.map((provider) => {
              const card = PROVIDER_CARDS[provider];
              const hosted = group.id === "hosted";
              return (
                <label
                  key={provider}
                  className={`provider-card${picked === provider ? " provider-card-picked" : ""}`}
                  data-provider={provider}
                >
                  <input
                    type="radio"
                    name={`prompt-${prompt.promptId}`}
                    value={provider}
                    checked={picked === provider}
                    onChange={() => setPicked(provider)}
                  />
                  <span className="provider-card-name">
                    <Icon name={hosted ? "hosted" : "local"} />
                    {card.name}
                  </span>
                  <span className="provider-card-text">{card.description}</span>
                  {hosted && <span className="provider-card-note">{HOSTED_SETUP_NOTE}</span>}
                </label>
              );
            })}
          </div>
        </fieldset>
      ))}
      {prompt.error !== undefined && (
        <p className="field-problem" role="alert">
          {prompt.error}
        </p>
      )}
      <div className="setup-footer">
        <button type="submit" className="button">
          <Icon name="chevron-right" />
          Continue
        </button>
        <button
          type="button"
          className="button button-quiet"
          onClick={() => onAnswer({ ok: false })}
        >
          <Icon name="chevron-left" />
          Back
        </button>
      </div>
    </form>
  );
}

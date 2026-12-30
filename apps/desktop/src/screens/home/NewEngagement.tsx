import {
  Classification,
  HOSTED_PROVIDERS,
  IsmVersion,
  LOCAL_PROVIDERS,
  ModelProvider,
} from "@aa/core";
import {
  BASE_URL_HELP,
  CLASSIFICATION_CHOICES,
  CLASSIFICATION_HELP,
  hostedProviderNote,
  ISM_HELP,
  KEY_ENV_HELP,
  LOCAL_SERVER_HELP,
  MODEL_HELP,
  NAME_HELP,
  PROVIDER_HELP,
  RECOVERY_HELP,
  releaseChoices,
} from "@aa/ui/pure";
import { type ReactNode, useId, useState } from "react";
import { Dialog } from "#src/kit/Dialog.tsx";
import { Icon } from "#src/kit/icons.tsx";
import {
  EMPTY_FORM,
  formProblems,
  type NewEngagementForm,
  pinnedHost,
  providerAsk,
  providersFor,
  withClassification,
  withProvider,
  withRelease,
} from "#src/screens/home/new-engagement.ts";
import { Button } from "#src/ui/button.tsx";
import { Checkbox, Input, NativeSelect } from "#src/ui/input.tsx";

export interface NewEngagementProps {
  readonly busy: boolean;
  /** The form to start from: the provider setup chose (#260); empty otherwise. */
  readonly start?: NewEngagementForm | undefined;
  /** The ISM releases the engine bundles, oldest first; the newest is chosen (#304). */
  readonly releases: readonly IsmVersion[];
  readonly onCreate: (form: NewEngagementForm) => void;
  readonly onClose: () => void;
}

function Row({
  id,
  label,
  help,
  problem,
  children,
}: {
  id: string;
  label: string;
  help?: string | undefined;
  problem?: string | undefined;
  children: ReactNode;
}) {
  return (
    <div className="field">
      <label htmlFor={id} className="field-label">
        {label}
      </label>
      {children}
      {help !== undefined && <span className="field-hint">{help}</span>}
      {problem !== undefined && (
        <span className="field-problem" role="alert">
          {problem}
        </span>
      )}
    </div>
  );
}

/** The fields under "More options": shown open when one of them has a problem. */
const MORE: readonly (keyof NewEngagementForm)[] = ["model", "keyEnv"];

/**
 * The new engagement wizard (P14-T6, #256): the questions of `aa init` in the order an assessor
 * answers them (name, classification, ISM release, provider) and then only the address that provider needs:
 * a local server's address, nothing for a pinned hosted provider, or an OpenAI-compatible
 * service's base URL. What it leaves open (the model unless named, the API key and, for a hosted provider, the consent that equals `--allow-hosted`) the engine asks next, in
 * `aa init`'s own words. The passphrase goes to the engine once and is cleared from the form.
 */
export function NewEngagement({ busy, start, releases, onCreate, onClose }: NewEngagementProps) {
  const id = useId();
  const [draft, setForm] = useState<NewEngagementForm>(start ?? EMPTY_FORM);
  const form = withRelease(draft, releases);
  const [shown, setShown] = useState<ReturnType<typeof formProblems>>({});
  const set = (change: Partial<NewEngagementForm>) => setForm((f) => ({ ...f, ...change }));
  const allowed = providersFor(form.classification);
  const hosted = HOSTED_PROVIDERS.filter((p) => allowed.includes(p));
  const ask = providerAsk(form.provider);
  const host = pinnedHost(form.provider);
  const moreOpen = MORE.some((key) => shown[key] !== undefined);
  return (
    <Dialog title="New engagement" onClose={onClose} wide>
      <form
        className="form"
        noValidate
        onSubmit={(event) => {
          event.preventDefault();
          const problems = formProblems(form);
          setShown(problems);
          if (Object.keys(problems).length > 0) return;
          onCreate(form);
          setForm((f) => ({ ...f, passphrase: "", repeat: "" }));
        }}
      >
        <Row
          id={`${id}-name`}
          label="Engagement name (kept encrypted)"
          help={NAME_HELP}
          problem={shown.name}
        >
          <Input
            id={`${id}-name`}
            value={form.name}
            onChange={(e) => set({ name: e.target.value })}
            required
          />
        </Row>
        <Row id={`${id}-class`} label="System classification" help={CLASSIFICATION_HELP}>
          <NativeSelect
            id={`${id}-class`}
            value={form.classification}
            onChange={(e) =>
              setForm((f) => withClassification(f, Classification.parse(e.target.value)))
            }
          >
            {CLASSIFICATION_CHOICES.map((choice) => (
              <option key={choice.value} value={choice.value}>
                {choice.label} ({choice.hint})
              </option>
            ))}
          </NativeSelect>
        </Row>
        {releases.length > 0 && (
          <Row id={`${id}-ism`} label="ISM release" help={ISM_HELP}>
            <NativeSelect
              id={`${id}-ism`}
              value={form.ism}
              onChange={(e) => set({ ism: IsmVersion.parse(e.target.value) })}
            >
              {releaseChoices(releases).map((choice) => (
                <option key={choice.value} value={choice.value}>
                  {choice.label}
                </option>
              ))}
            </NativeSelect>
          </Row>
        )}
        <Row
          id={`${id}-provider`}
          label="Chat provider"
          help={PROVIDER_HELP}
          problem={shown.provider}
        >
          <NativeSelect
            id={`${id}-provider`}
            value={form.provider}
            onChange={(e) => setForm((f) => withProvider(f, ModelProvider.parse(e.target.value)))}
          >
            <optgroup label="On this computer or your network">
              {LOCAL_PROVIDERS.map((provider) => (
                <option key={provider} value={provider}>
                  {provider}
                </option>
              ))}
            </optgroup>
            {hosted.length > 0 && (
              <optgroup label="Hosted services, NC engagements only">
                {hosted.map((provider) => (
                  <option key={provider} value={provider}>
                    {provider}
                  </option>
                ))}
              </optgroup>
            )}
          </NativeSelect>
        </Row>
        {ask === "local" && (
          <Row
            id={`${id}-endpoint`}
            label="Local model server address"
            help={LOCAL_SERVER_HELP}
            problem={shown.endpoint}
          >
            <Input
              id={`${id}-endpoint`}
              value={form.endpoint}
              onChange={(e) => set({ endpoint: e.target.value })}
            />
          </Row>
        )}
        {ask === "pinned" && host !== undefined && (
          <p className="field-note" data-provider-note={form.provider}>
            <Icon name="hosted" />
            {hostedProviderNote(host)}
          </p>
        )}
        {ask === "baseUrl" && (
          <Row
            id={`${id}-base-url`}
            label="Provider base URL"
            help={`${BASE_URL_HELP} NC engagements only: you are asked to agree before anything is sent.`}
            problem={shown.baseUrl}
          >
            <Input
              id={`${id}-base-url`}
              value={form.baseUrl}
              required
              onChange={(e) => set({ baseUrl: e.target.value })}
            />
          </Row>
        )}
        {ask !== "pinned" && (
          <label className="field-toggle">
            <Checkbox
              checked={form.insecureLan}
              onChange={(e) => set({ insecureLan: e.target.checked })}
            />
            Allow plain http to a server on the LAN (audited)
          </label>
        )}
        <details className="more-options" open={moreOpen || undefined}>
          <summary>More options</summary>
          <Row id={`${id}-model`} label="Model name" help={MODEL_HELP} problem={shown.model}>
            <Input
              id={`${id}-model`}
              value={form.model}
              placeholder="Chosen next from the provider's list if left empty"
              onChange={(e) => set({ model: e.target.value })}
            />
          </Row>
          {ask !== "local" && (
            <Row
              id={`${id}-key-env`}
              label="API key variable"
              help={KEY_ENV_HELP}
              problem={shown.keyEnv}
            >
              <Input
                id={`${id}-key-env`}
                value={form.keyEnv}
                placeholder="Asked next if left empty"
                onChange={(e) => set({ keyEnv: e.target.value })}
              />
            </Row>
          )}
        </details>
        <Row
          id={`${id}-pass`}
          label="Passphrase"
          help="It protects the engagement's keys. It is sent once to the engine and never kept by the app."
          problem={shown.passphrase}
        >
          <Input
            id={`${id}-pass`}
            type="password"
            autoComplete="new-password"
            value={form.passphrase}
            onChange={(e) => set({ passphrase: e.target.value })}
          />
        </Row>
        <Row id={`${id}-repeat`} label="Repeat the passphrase" problem={shown.repeat}>
          <Input
            id={`${id}-repeat`}
            type="password"
            autoComplete="new-password"
            value={form.repeat}
            onChange={(e) => set({ repeat: e.target.value })}
          />
        </Row>
        <label className="field-toggle">
          <Checkbox checked={form.recovery} onChange={(e) => set({ recovery: e.target.checked })} />
          Make a recovery key
          {form.recovery ? " (recommended)" : " (turning it off is not recommended)"}
        </label>
        <span className="field-hint">{RECOVERY_HELP}</span>
        <div className="form-actions">
          <Button type="submit" disabled={busy}>
            <Icon name="add" />
            Create the engagement
          </Button>
          <Button variant="secondary" onClick={onClose}>
            Cancel
          </Button>
        </div>
      </form>
    </Dialog>
  );
}

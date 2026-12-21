import { Classification } from "@aa/core";
import {
  CLASSIFICATION_CHOICES,
  CLASSIFICATION_HELP,
  ENDPOINT_HELP,
  NAME_HELP,
  RECOVERY_HELP,
} from "@aa/ui/pure";
import { type ReactNode, useId, useState } from "react";
import { Dialog } from "#src/kit/Dialog.tsx";
import {
  EMPTY_FORM,
  formProblems,
  keptProvider,
  type NewEngagementForm,
  providersFor,
} from "#src/screens/home/new-engagement.ts";

export interface NewEngagementProps {
  readonly busy: boolean;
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

/**
 * The new engagement wizard (P14-T6): the questions of `aa init`, each with its explanation.
 * What it leaves open (the ISM release, the model, the API key and, for a hosted provider on an
 * NC engagement, the consent that equals `--allow-hosted`) the engine asks next, in `aa init`'s
 * own words. The passphrase goes to the engine once and is cleared from the form.
 */
export function NewEngagement({ busy, onCreate, onClose }: NewEngagementProps) {
  const id = useId();
  const [form, setForm] = useState<NewEngagementForm>(EMPTY_FORM);
  const [shown, setShown] = useState<ReturnType<typeof formProblems>>({});
  const set = (change: Partial<NewEngagementForm>) => setForm((f) => ({ ...f, ...change }));
  const providers = providersFor(form.classification);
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
          <input
            id={`${id}-name`}
            value={form.name}
            onChange={(e) => set({ name: e.target.value })}
            required
          />
        </Row>
        <Row id={`${id}-class`} label="System classification" help={CLASSIFICATION_HELP}>
          <select
            id={`${id}-class`}
            value={form.classification}
            onChange={(e) => {
              const classification = Classification.parse(e.target.value);
              set({ classification, provider: keptProvider(classification, form.provider) });
            }}
          >
            {CLASSIFICATION_CHOICES.map((choice) => (
              <option key={choice.value} value={choice.value}>
                {choice.label} ({choice.hint})
              </option>
            ))}
          </select>
        </Row>
        <Row
          id={`${id}-endpoint`}
          label="Model server base URL"
          help={`${ENDPOINT_HELP} Leave it empty for the provider's default.`}
        >
          <input
            id={`${id}-endpoint`}
            value={form.endpoint}
            placeholder="http://127.0.0.1:8080/v1"
            onChange={(e) => set({ endpoint: e.target.value })}
          />
        </Row>
        <label className="field-toggle">
          <input
            type="checkbox"
            checked={form.insecureLan}
            onChange={(e) => set({ insecureLan: e.target.checked })}
          />
          Allow plain http to a server on the LAN (audited)
        </label>
        <Row
          id={`${id}-provider`}
          label="Chat provider"
          help={
            form.classification === "NC"
              ? "Hosted providers ask for your consent next, recorded in the audit log."
              : "Hosted providers are only for NC engagements."
          }
          problem={shown.provider}
        >
          <select
            id={`${id}-provider`}
            value={form.provider}
            onChange={(e) => set({ provider: e.target.value as NewEngagementForm["provider"] })}
          >
            <option value="">Ask me next</option>
            {providers.map((provider) => (
              <option key={provider} value={provider}>
                {provider}
              </option>
            ))}
          </select>
        </Row>
        <Row
          id={`${id}-pass`}
          label="Passphrase"
          help="It protects the engagement's keys. It is sent once to the engine and never kept by the app."
          problem={shown.passphrase}
        >
          <input
            id={`${id}-pass`}
            type="password"
            autoComplete="new-password"
            value={form.passphrase}
            onChange={(e) => set({ passphrase: e.target.value })}
          />
        </Row>
        <Row id={`${id}-repeat`} label="Repeat the passphrase" problem={shown.repeat}>
          <input
            id={`${id}-repeat`}
            type="password"
            autoComplete="new-password"
            value={form.repeat}
            onChange={(e) => set({ repeat: e.target.value })}
          />
        </Row>
        <label className="field-toggle">
          <input
            type="checkbox"
            checked={form.recovery}
            onChange={(e) => set({ recovery: e.target.checked })}
          />
          Make a recovery key
          {form.recovery ? " (recommended)" : " (turning it off is not recommended)"}
        </label>
        <span className="field-hint">{RECOVERY_HELP}</span>
        <div className="form-actions">
          <button type="submit" className="button" disabled={busy}>
            Create the engagement
          </button>
          <button type="button" className="button button-quiet" onClick={onClose}>
            Cancel
          </button>
        </div>
      </form>
    </Dialog>
  );
}

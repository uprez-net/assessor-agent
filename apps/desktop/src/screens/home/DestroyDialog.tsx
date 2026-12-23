import { useId, useState } from "react";
import { Dialog } from "#src/kit/Dialog.tsx";
import { Button } from "#src/ui/button.tsx";
import { Checkbox, Input } from "#src/ui/input.tsx";

export interface DestroyForm {
  readonly typed: string;
  readonly recovery: boolean;
  readonly secret: string;
  readonly publicKey: string;
}

/**
 * Destroy an engagement for good (P14-T6), as `aa destroy`: the assessor types the engagement's
 * name (or its id) back, then gives the passphrase or recovery code. The keys and files are
 * erased and a signed record kept. An unfinished destroy is finished the same way; where no
 * keychain pins the engagement's public key, it is asked for.
 */
export function DestroyDialog({
  engagementId,
  unreadable,
  busy,
  onDestroy,
  onClose,
}: {
  engagementId: string;
  unreadable: boolean;
  busy: boolean;
  onDestroy: (form: DestroyForm) => void;
  onClose: () => void;
}) {
  const id = useId();
  const [form, setForm] = useState<DestroyForm>({
    typed: "",
    recovery: false,
    secret: "",
    publicKey: "",
  });
  const set = (change: Partial<DestroyForm>) => setForm((f) => ({ ...f, ...change }));
  return (
    <Dialog
      title={unreadable ? "Finish destroying this engagement" : "Destroy this engagement for good"}
      danger
      onClose={onClose}
    >
      <p>
        Engagement <code>{engagementId}</code>: its keys, evidence, findings and audit log are
        erased and cannot be brought back. A signed record of the destroy is kept.
      </p>
      <form
        className="form"
        onSubmit={(event) => {
          event.preventDefault();
          onDestroy(form);
          set({ secret: "" });
        }}
      >
        <div className="field">
          <label htmlFor={`${id}-typed`} className="field-label">
            Type the engagement's name, or its id, to confirm
          </label>
          <Input
            id={`${id}-typed`}
            value={form.typed}
            autoComplete="off"
            onChange={(e) => set({ typed: e.target.value })}
          />
        </div>
        <label className="field-toggle">
          <Checkbox checked={form.recovery} onChange={(e) => set({ recovery: e.target.checked })} />
          Use the recovery code instead of the passphrase
        </label>
        <div className="field">
          <label htmlFor={`${id}-secret`} className="field-label">
            {form.recovery ? "Recovery code" : "Passphrase"}
          </label>
          <Input
            id={`${id}-secret`}
            type="password"
            autoComplete="off"
            value={form.secret}
            onChange={(e) => set({ secret: e.target.value })}
          />
        </div>
        {unreadable && (
          <div className="field">
            <label htmlFor={`${id}-key`} className="field-label">
              The engagement's public key
            </label>
            <Input
              id={`${id}-key`}
              value={form.publicKey}
              onChange={(e) => set({ publicKey: e.target.value })}
            />
            <span className="field-hint">
              Only where no OS keychain pins it: from the engagement's seal or audit export.
            </span>
          </div>
        )}
        <div className="form-actions">
          <Button
            type="submit"
            variant="destructive"
            disabled={busy || form.typed.trim() === "" || form.secret === ""}
          >
            Destroy for good
          </Button>
          <Button variant="secondary" onClick={onClose}>
            Cancel
          </Button>
        </div>
      </form>
    </Dialog>
  );
}

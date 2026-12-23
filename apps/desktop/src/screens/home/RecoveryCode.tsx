import { useState } from "react";
import { Dialog } from "#src/kit/Dialog.tsx";
import { Button } from "#src/ui/button.tsx";
import { Checkbox } from "#src/ui/input.tsx";

/**
 * The recovery code, shown once (P14-T6), large, with Copy. The assessor ticks that they stored
 * it before moving on: their own acknowledgement, not a terms box. It is not written to any
 * file by the app (no client secret goes to disk unencrypted); the code is dropped from memory
 * when this dialog closes.
 */
export function RecoveryCode({ code, onDone }: { code: string; onDone: () => void }) {
  const [stored, setStored] = useState(false);
  const [copied, setCopied] = useState(false);
  return (
    <Dialog title="Store the recovery code now">
      <p>
        It opens the engagement if the passphrase is lost. It is shown only this once: write it down
        and keep it offline.
      </p>
      <p className="recovery-code">
        <span className="visually-hidden">Recovery code: </span>
        {code}
      </p>
      <div className="form-actions">
        <Button
          variant="secondary"
          onClick={() => void navigator.clipboard?.writeText(code).then(() => setCopied(true))}
        >
          {copied ? "Copied" : "Copy"}
        </Button>
      </div>
      <label className="choice">
        <Checkbox checked={stored} onChange={(e) => setStored(e.target.checked)} />I have stored the
        recovery code
      </label>
      <div className="form-actions">
        <Button disabled={!stored} onClick={onDone}>
          Continue
        </Button>
      </div>
    </Dialog>
  );
}

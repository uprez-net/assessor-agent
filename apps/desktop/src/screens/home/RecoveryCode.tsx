import { useState } from "react";
import { Dialog } from "#src/kit/Dialog.tsx";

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
        <button
          type="button"
          className="button button-quiet"
          onClick={() => void navigator.clipboard?.writeText(code).then(() => setCopied(true))}
        >
          {copied ? "Copied" : "Copy"}
        </button>
      </div>
      <label className="choice">
        <input type="checkbox" checked={stored} onChange={(e) => setStored(e.target.checked)} />I
        have stored the recovery code
      </label>
      <div className="form-actions">
        <button type="button" className="button" disabled={!stored} onClick={onDone}>
          Continue
        </button>
      </div>
    </Dialog>
  );
}

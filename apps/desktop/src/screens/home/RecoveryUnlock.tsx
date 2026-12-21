import { useId, useState } from "react";
import { Dialog } from "#src/kit/Dialog.tsx";

/** Open an engagement with its recovery code (P14-T6), as `aa unlock --recovery`. */
export function RecoveryUnlock({
  busy,
  onUnlock,
  onClose,
}: {
  busy: boolean;
  onUnlock: (code: string) => void;
  onClose: () => void;
}) {
  const id = useId();
  const [code, setCode] = useState("");
  return (
    <Dialog title="Open with the recovery code" onClose={onClose}>
      <form
        className="form"
        onSubmit={(event) => {
          event.preventDefault();
          onUnlock(code);
          setCode("");
        }}
      >
        <div className="field">
          <label htmlFor={id} className="field-label">
            Recovery code
          </label>
          <input
            id={id}
            type="password"
            autoComplete="off"
            value={code}
            onChange={(e) => setCode(e.target.value)}
          />
        </div>
        <div className="form-actions">
          <button type="submit" className="button" disabled={busy || code.trim() === ""}>
            Open
          </button>
          <button type="button" className="button button-quiet" onClick={onClose}>
            Cancel
          </button>
        </div>
      </form>
    </Dialog>
  );
}

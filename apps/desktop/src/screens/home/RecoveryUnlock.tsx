import { useId, useState } from "react";
import { Dialog } from "#src/kit/Dialog.tsx";
import { Button } from "#src/ui/button.tsx";
import { Input } from "#src/ui/input.tsx";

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
          <Input
            id={id}
            type="password"
            autoComplete="off"
            value={code}
            onChange={(e) => setCode(e.target.value)}
          />
        </div>
        <div className="form-actions">
          <Button type="submit" disabled={busy || code.trim() === ""}>
            Open
          </Button>
          <Button variant="secondary" onClick={onClose}>
            Cancel
          </Button>
        </div>
      </form>
    </Dialog>
  );
}

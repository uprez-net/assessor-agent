import { type ReactNode, useEffect, useId, useRef } from "react";

export interface DialogProps {
  readonly title: string;
  readonly children: ReactNode;
  /** Esc and the close control; omitted for a dialog that must be answered. */
  readonly onClose?: (() => void) | undefined;
  /** Drawn in the warning colour, with the act named on its buttons. */
  readonly danger?: boolean | undefined;
  readonly wide?: boolean | undefined;
  /** Names what the dialog is for, as `data-kind` (a sidecar question is "prompt"). */
  readonly kind?: string | undefined;
}

const FOCUSABLE = 'button, [href], input, select, textarea, [tabindex]:not([tabindex="-1"])';

/**
 * A modal dialog (P14-T4): labelled by its title, focus moved in and kept in while it is open,
 * Esc closes it when it may be closed, focus returned on close. The native `<dialog>` element in
 * its modal mode keeps the page behind it inert.
 */
export function Dialog({ title, children, onClose, danger, wide, kind }: DialogProps) {
  const ref = useRef<HTMLDialogElement>(null);
  const titleId = useId();
  useEffect(() => {
    const dialog = ref.current;
    if (dialog === null) return;
    const before = document.activeElement as HTMLElement | null;
    if (!dialog.open) dialog.showModal();
    dialog.querySelector<HTMLElement>("[data-autofocus], input, select, textarea, button")?.focus();
    return () => {
      if (dialog.open) dialog.close();
      before?.focus();
    };
  }, []);
  return (
    <dialog
      ref={ref}
      className={`dialog${danger === true ? " dialog-danger" : ""}${wide === true ? " dialog-wide" : ""}`}
      aria-labelledby={titleId}
      data-kind={kind}
      onCancel={(event) => {
        event.preventDefault();
        onClose?.();
      }}
      onKeyDown={(event) => {
        if (event.key !== "Tab") return;
        const items = [...(ref.current?.querySelectorAll<HTMLElement>(FOCUSABLE) ?? [])];
        const first = items[0];
        const last = items.at(-1);
        if (event.shiftKey && document.activeElement === first) {
          event.preventDefault();
          last?.focus();
        } else if (!event.shiftKey && document.activeElement === last) {
          event.preventDefault();
          first?.focus();
        }
      }}
    >
      <h2 id={titleId} className="dialog-title">
        {danger === true && <span className="tone-label">Warning: </span>}
        {title}
      </h2>
      {children}
    </dialog>
  );
}

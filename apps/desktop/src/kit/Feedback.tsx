import type { GuiEventOf } from "@aa/core";
import type { ReactNode } from "react";
import { errorView } from "#src/kit/errors.ts";
import { Icon, type IconName } from "#src/kit/icons.tsx";
import type { LogEntry } from "#src/state/app-state.ts";
import { Button } from "#src/ui/button.tsx";

/** An empty state: what is missing, why it matters, and the one next step as a button. */
export function EmptyState({
  title,
  children,
  action,
  icon = "info",
}: {
  title: string;
  children?: ReactNode;
  action?: ReactNode;
  icon?: IconName;
}) {
  return (
    <div className="empty-state">
      <Icon name={icon} className="empty-icon" />
      <p className="empty-title">{title}</p>
      {children !== undefined && <p className="empty-text">{children}</p>}
      {action}
    </div>
  );
}

/** Each tone's icon, beside its word: status is never told by colour alone. */
export const TONE_ICONS: Readonly<Record<string, IconName>> = {
  error: "error",
  warning: "warning",
  success: "success",
  info: "info",
};

const TONE_WORDS: Readonly<Record<string, string>> = {
  error: "Error",
  warning: "Warning",
  success: "Done",
  info: "Note",
};

/** An error as the app shows it: exit code 1, 2 or 3, each in its own words (P14-T15). */
export function ErrorBanner({
  error,
  onReport,
}: {
  error: Pick<GuiEventOf<"error">, "code" | "exitCode" | "message">;
  onReport?: (() => void) | undefined;
}) {
  const view = errorView(error);
  return (
    <div className={`banner banner-${view.kind}`} role="alert">
      <p className="banner-heading">
        <Icon name={view.kind === "security" ? "lock" : "error"} />
        {view.heading}
      </p>
      <p className="banner-message">{view.message}</p>
      <p className="banner-next">{view.next}</p>
      {view.report && onReport !== undefined && (
        <Button variant="secondary" className="mt-3" onClick={onReport}>
          Prepare an issue report
        </Button>
      )}
    </div>
  );
}

/** The newest notices, each saying its tone in words and staying until it is dismissed. */
export function Toasts({
  entries,
  onDismiss,
}: {
  entries: readonly LogEntry[];
  onDismiss: (id: number) => void;
}) {
  const notices = entries.filter((entry) => entry.title === undefined).slice(-3);
  return (
    <div className="toasts" role="log" aria-live="polite" aria-label="Notices">
      {notices.map((entry) => (
        <p key={entry.id} className={`toast tone-${entry.tone}`}>
          {TONE_ICONS[entry.tone] !== undefined && (
            <Icon name={TONE_ICONS[entry.tone] as IconName} />
          )}
          <span className="toast-text">
            {TONE_WORDS[entry.tone] !== undefined && (
              <span className="tone-label">{TONE_WORDS[entry.tone]}: </span>
            )}
            {entry.text}
          </span>
          <Button variant="ghost" size="sm" onClick={() => onDismiss(entry.id)}>
            Dismiss
            <span className="visually-hidden"> this notice</span>
          </Button>
        </p>
      ))}
    </div>
  );
}

/** The CLI's text for a result, as `aa` prints it, for actions with no table of their own. */
export function OutputBlock({ entry }: { entry: LogEntry }) {
  return (
    <section className={`output tone-${entry.tone}`} aria-label={entry.title ?? "Output"}>
      {entry.title !== undefined && <h3 className="output-title">{entry.title}</h3>}
      <pre className="output-text">{entry.text}</pre>
    </section>
  );
}

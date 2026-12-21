import { useEffect, useId, useState } from "react";
import { Badge } from "#src/kit/Badge.tsx";
import { Tooltip } from "#src/kit/Help.tsx";
import { Icon } from "#src/kit/icons.tsx";
import { useApp, useAppState } from "#src/shell/context.ts";
import { countdown } from "#src/shell/labels.ts";

/** Seconds until `lockAt`, ticking once a second. */
function useSecondsLeft(lockAt: number | null): number | null {
  const [now, setNow] = useState(Date.now());
  useEffect(() => {
    if (lockAt === null) return;
    const timer = setInterval(() => setNow(Date.now()), 1_000);
    return () => clearInterval(timer);
  }, [lockAt]);
  return lockAt === null ? null : Math.max(0, (lockAt - now) / 1000);
}

/**
 * The header bar (#255): the engagement's name, its classification badge and Lock on one line,
 * even at 900 by 600. The ISM release, the chat and embeddings models (hosted ones marked in
 * words, and flagged on the bar itself), the idle lock's countdown and Switch sit in a details
 * popover.
 */
export function HeaderBar() {
  const app = useApp();
  const engagement = useAppState((state) => state.engagement);
  const segments = useAppState((state) => state.segments);
  const lockAt = useAppState((state) => state.lockAt);
  const left = useSecondsLeft(lockAt);
  const [details, setDetails] = useState(false);
  const detailsId = useId();
  if (engagement === null) {
    return (
      <header className="header">
        <span className="header-note">No engagement open</span>
      </header>
    );
  }
  const models = segments.filter((s) => s.label === "chat" || s.label === "embeddings");
  const hosted = models.some((segment) => segment.tone === "warning");
  return (
    <header className="header">
      <span className="header-title">{engagement.name}</span>
      <Tooltip text="Classification: the highest classification of the information assessed">
        {/* biome-ignore lint/a11y/noNoninteractiveTabindex: a tooltip target must take keyboard focus to show its words (#258) */}
        <span className="header-badge" tabIndex={0}>
          <Badge tone="primary" icon="lock">
            {engagement.classification}
          </Badge>
        </span>
      </Tooltip>
      {hosted && (
        <Tooltip text="A hosted model is in use: questions and evidence excerpts go to that service over the internet">
          {/* biome-ignore lint/a11y/noNoninteractiveTabindex: a tooltip target must take keyboard focus to show its words (#258) */}
          <span className="header-badge" tabIndex={0}>
            <Badge tone="warning" icon="hosted">
              Hosted model
            </Badge>
          </span>
        </Tooltip>
      )}
      <span className="header-spacer" />
      <span className="header-details">
        <button
          type="button"
          className="button button-quiet"
          aria-expanded={details}
          aria-controls={detailsId}
          onClick={() => setDetails((was) => !was)}
          onKeyDown={(event) => {
            if (event.key === "Escape" && details) {
              event.stopPropagation();
              setDetails(false);
            }
          }}
        >
          <Icon name="info" /> Details
        </button>
        <div id={detailsId} className="header-popover" hidden={!details}>
          <dl className="facts">
            <dt>ISM release</dt>
            <dd>{engagement.ismVersion}</dd>
            {models.map((segment) => (
              <div key={segment.label} className="facts-row">
                <dt>{segment.label === "chat" ? "Chat model" : "Embeddings model"}</dt>
                <dd className={segment.tone === "warning" ? "is-warning" : undefined}>
                  {segment.value}
                </dd>
              </div>
            ))}
            {left !== null && (
              <>
                <dt>Locks after no input in</dt>
                <dd role="timer" aria-live="off">
                  {countdown(left)}
                </dd>
              </>
            )}
          </dl>
          <button
            type="button"
            className="button button-quiet"
            onClick={() => void app.request({ request: "lock", switching: true })}
          >
            <Icon name="switch" /> Switch engagement
          </button>
        </div>
      </span>
      <Tooltip text="Lock the engagement now (Ctrl-Shift-L, or Cmd-Shift-L on a Mac)">
        <button
          type="button"
          className="button button-quiet"
          onClick={() => void app.request({ request: "lock" })}
        >
          <Icon name="lock" /> Lock
        </button>
      </Tooltip>
    </header>
  );
}

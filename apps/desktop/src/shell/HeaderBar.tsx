import { useEffect, useState } from "react";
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
 * The terminal app's header bar (P14-T3): the engagement's name, its classification badge, the
 * ISM release, the chat and embeddings models (hosted ones marked in words), and the idle lock's
 * countdown, with Lock and Switch.
 */
export function HeaderBar() {
  const app = useApp();
  const engagement = useAppState((state) => state.engagement);
  const segments = useAppState((state) => state.segments);
  const lockAt = useAppState((state) => state.lockAt);
  const left = useSecondsLeft(lockAt);
  if (engagement === null) {
    return (
      <header className="header">
        <span className="header-title">Assessor Agent</span>
        <span className="header-note">No engagement open</span>
      </header>
    );
  }
  const models = segments.filter((s) => s.label === "chat" || s.label === "embeddings");
  return (
    <header className="header">
      <span className="header-title">{engagement.name}</span>
      <span className={`badge badge-${engagement.classification}`} title="Classification">
        {engagement.classification}
      </span>
      <span className="header-fact">ISM {engagement.ismVersion}</span>
      {models.map((segment) => (
        <span
          key={segment.label}
          className={`header-fact${segment.tone === "warning" ? " is-warning" : ""}`}
        >
          {segment.label}: {segment.value}
        </span>
      ))}
      <span className="header-spacer" />
      {left !== null && (
        <span
          className="header-fact"
          role="timer"
          aria-live="off"
          title="Locks after this long without input"
        >
          Locks in {countdown(left)}
        </span>
      )}
      <button
        type="button"
        className="button button-quiet"
        onClick={() => void app.request({ request: "lock" })}
      >
        Lock
      </button>
      <button
        type="button"
        className="button button-quiet"
        onClick={() => void app.request({ request: "lock", switching: true })}
      >
        Switch
      </button>
    </header>
  );
}

import type { WorkView } from "#src/state/app-state.ts";
import { Button } from "#src/ui/button.tsx";

/** "12 s", "2 min 5 s": how long a stage took. */
export function took(ms: number): string {
  const seconds = Math.max(0, Math.round(ms / 1000));
  if (seconds < 60) return `${seconds} s`;
  return `${Math.floor(seconds / 60)} min ${seconds % 60} s`;
}

export interface WorkPanelProps {
  readonly work: WorkView;
  readonly now: number;
  readonly onStop: () => void;
}

/**
 * The work in hand (P14-T4): each stage with a tick when done and its time, a progress bar once
 * progress arrives, Stop while it can stop, and the CLI's note once Stop was pressed.
 */
export function WorkPanel({ work, now, onStop }: WorkPanelProps) {
  const { progress } = work;
  return (
    <section className="work-panel" aria-label={`Work in hand: ${work.title}`}>
      <h2 className="work-title">{work.title}</h2>
      <ol className="stages">
        {work.stages.map((stage) => {
          const done = stage.endedAt !== undefined;
          return (
            <li
              key={`${stage.startedAt}-${stage.label}`}
              className={done ? "stage-done" : "stage-active"}
            >
              <span aria-hidden="true">{done ? "✓" : "…"}</span> <span>{stage.label}</span>{" "}
              <span className="stage-state">{done ? "done" : "in progress"}</span>{" "}
              <span className="stage-time">{took((stage.endedAt ?? now) - stage.startedAt)}</span>
            </li>
          );
        })}
      </ol>
      {progress !== undefined && (
        <p>
          <progress max={Math.max(progress.total, 1)} value={progress.done} aria-label="Progress" />{" "}
          {progress.done} of {progress.total}
        </p>
      )}
      {work.stopping && (
        <p role="status">Stopping after the step in hand; what is already done is kept.</p>
      )}
      {work.cancellable && !work.stopping && (
        <Button variant="destructive" onClick={onStop}>
          Stop
        </Button>
      )}
    </section>
  );
}

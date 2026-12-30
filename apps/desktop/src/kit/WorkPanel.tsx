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

/** How far work has got: a bar that moves without a count until the engine gives one. */
export function WorkProgress({ work, className }: { work: WorkView; className?: string }) {
  const { progress, title } = work;
  const counted = progress !== undefined && progress.total > 0;
  return (
    <progress
      className={className}
      aria-label={`Progress: ${title}`}
      {...(counted && { max: progress.total, value: progress.done })}
    />
  );
}

/**
 * The work in hand (P14-T4), kept small: its title, the stage it is at, a progress bar and Stop.
 * Every stage so far, each with its time, is folded under Steps, since long work has hundreds.
 */
export function WorkPanel({ work, now, onStop }: WorkPanelProps) {
  const { progress, stages } = work;
  return (
    <section className="work-panel" aria-label={`Work in hand: ${work.title}`}>
      <div className="work-head">
        <h2 className="work-title">{work.title}</h2>
        <span className="work-stage">{stages.at(-1)?.label ?? "Starting"}</span>
        <span className="stage-time">{took(now - work.startedAt)}</span>
        {work.cancellable && !work.stopping && (
          <Button variant="destructive" size="sm" onClick={onStop}>
            Stop
          </Button>
        )}
      </div>
      <div className="work-progress">
        <WorkProgress work={work} />
        {progress !== undefined && (
          <span>
            {progress.done} of {progress.total}
          </span>
        )}
      </div>
      {work.stopping && (
        <p role="status">Stopping after the step in hand; what is already done is kept.</p>
      )}
      {stages.length > 0 && (
        <details className="help">
          <summary>Steps ({stages.length})</summary>
          <ol className="stages">
            {stages.map((stage, index) => {
              const done = stage.endedAt !== undefined;
              return (
                <li
                  // biome-ignore lint/suspicious/noArrayIndexKey: stages are only ever added at the end
                  key={index}
                  className={done ? "stage-done" : "stage-active"}
                >
                  <span aria-hidden="true">{done ? "✓" : "…"}</span> <span>{stage.label}</span>{" "}
                  <span className="stage-state">{done ? "done" : "in progress"}</span>{" "}
                  <span className="stage-time">
                    {took((stage.endedAt ?? now) - stage.startedAt)}
                  </span>
                </li>
              );
            })}
          </ol>
        </details>
      )}
    </section>
  );
}

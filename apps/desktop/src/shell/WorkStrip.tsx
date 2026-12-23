import { useApp, useAppState } from "#src/shell/context.ts";
import { Button } from "#src/ui/button.tsx";

/** The bottom strip: the work in hand, its stage and progress, and Stop when it can stop. */
export function WorkStrip() {
  const app = useApp();
  const work = useAppState((state) => state.work);
  const engine = useAppState((state) => state.engine);
  if (work === null) {
    return (
      <footer className="strip">
        <span role="status">{engine.state === "running" ? "Ready" : `Engine ${engine.state}`}</span>
      </footer>
    );
  }
  const stage = work.stages.at(-1)?.label ?? "Starting";
  const { progress } = work;
  return (
    <footer className="strip">
      <span role="status" aria-live="polite">
        {work.title}: {stage}
        {progress !== undefined && ` (${progress.done} of ${progress.total})`}
        {work.stopping && " · Stopping after the step in hand; what is already done is kept."}
      </span>
      {progress !== undefined && progress.total > 0 && (
        <progress
          className="strip-progress"
          max={progress.total}
          value={progress.done}
          aria-label="Progress"
        />
      )}
      {work.cancellable && !work.stopping && (
        <Button variant="destructive" onClick={() => app.stop()}>
          Stop
        </Button>
      )}
    </footer>
  );
}

import { WorkProgress } from "#src/kit/WorkPanel.tsx";
import { useApp, useAppState } from "#src/shell/context.ts";
import type { JobView } from "#src/state/app-state.ts";
import { Button } from "#src/ui/button.tsx";

function Job({ job }: { job: JobView }) {
  const app = useApp();
  const stage = job.stages.at(-1)?.label ?? "Starting";
  const { progress } = job;
  return (
    <li className="strip">
      <span role="status" aria-live="polite">
        {job.title}: {stage}
        {progress !== undefined && ` (${progress.done} of ${progress.total})`}
        {job.stopping && " · Stopping after the step in hand; what is already done is kept."}
      </span>
      <WorkProgress work={job} className="strip-progress" />
      {job.cancellable && !job.stopping && (
        <Button variant="destructive" size="sm" onClick={() => app.stop(job.id)}>
          Stop<span className="visually-hidden"> {job.title}</span>
        </Button>
      )}
    </li>
  );
}

/** The bottom strip: each job in hand (#302) with its stage, progress, and Stop when it can stop. */
export function WorkStrip() {
  const jobs = useAppState((state) => state.jobs);
  const engine = useAppState((state) => state.engine);
  return (
    <footer>
      {jobs.length === 0 ? (
        <p className="strip" role="status">
          {engine.state === "running" ? "Ready" : `Engine ${engine.state}`}
        </p>
      ) : (
        <ul className="strips" aria-label="Work in hand">
          {jobs.map((job) => (
            <Job key={job.id} job={job} />
          ))}
        </ul>
      )}
    </footer>
  );
}

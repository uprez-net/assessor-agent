import { type GuiJob, jobsConflict, stillRunning } from "@aa/core";
import type { JobView } from "#src/state/app-state.ts";

/** Why a button is off: another job that lasts conflicts with what it starts (#302). */
export interface Blocked {
  /** What runs, in words; null when it is the button's own work, which its screen shows. */
  readonly why: string | null;
}

/** A quick read, such as the evidence list, ends before a button could say it waits for it. */
const lasts = ({ lane, turn }: GuiJob): boolean => lane !== "beside" || turn !== undefined;

/** What keeps `job` from starting now, or null when nothing does. */
export function blockedBy(jobs: readonly JobView[], job: GuiJob | null): Blocked | null {
  if (job === null) return null;
  const by = jobs.find((running) => lasts(running.job) && jobsConflict(running.job, job));
  if (by === undefined) return null;
  const own = job.turn !== undefined && by.job.turn === job.turn;
  return { why: own ? null : stillRunning(by) };
}

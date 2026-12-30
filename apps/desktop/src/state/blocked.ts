import { GUI_REQUEST_JOBS, type GuiJob, jobsConflict, stillRunning } from "@aa/core";
import type { JobView } from "#src/state/app-state.ts";

/** Why a button is off: another job that lasts conflicts with what it starts (#302). */
export interface Blocked {
  /** What runs, in words; null for a short job of the same kind, over before this is read. */
  readonly why: string | null;
}

/** A quick read, such as the evidence list, ends before a button could say it waits for it. */
const lasts = ({ lane, turn }: GuiJob): boolean => lane !== "beside" || turn !== undefined;

/** The one job of its kind that is not short: a model can take minutes to answer. */
const ASK_TURN = GUI_REQUEST_JOBS.ask?.turn;

/** What keeps `job` from starting now, or null when nothing does. */
export function blockedBy(jobs: readonly JobView[], job: GuiJob | null): Blocked | null {
  if (job === null) return null;
  const by = jobs.find((running) => lasts(running.job) && jobsConflict(running.job, job));
  if (by === undefined) return null;
  const short = by.job.lane === "beside" && by.job.turn === job.turn && job.turn !== ASK_TURN;
  return { why: short ? null : stillRunning(by) };
}

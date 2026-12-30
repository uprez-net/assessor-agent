import type { GuiRequestKind } from "#src/schemas/gui-requests.ts";

/**
 * What the desktop app may run at the same time on one engagement (#302). Defined once: the
 * sidecar refuses what conflicts, and the app can tell beforehand.
 *
 * - `background`: long work (ingest, map, gaps, an index rebuild), one at a time.
 * - `beside`: reading, asking, deciding and noting, beside background work and each other.
 * - `alone`: work that changes what the rest relies on, or needs the engagement still (settings,
 *   an export, a seal, an unlock).
 */
export type JobLane = "background" | "beside" | "alone";

export interface GuiJob {
  readonly lane: JobLane;
  /** Jobs that share a turn never run together, such as two questions of one conversation. */
  readonly turn?: string | undefined;
}

export const jobsConflict = (a: GuiJob, b: GuiJob): boolean =>
  a.lane === "alone" ||
  b.lane === "alone" ||
  (a.lane === "background" && b.lane === "background") ||
  (a.turn !== undefined && a.turn === b.turn);

/**
 * Each request as a job. Null is a control request, taken whatever runs: it answers, stops or
 * steers the work in hand rather than start its own or, as `update.check`, touches no engagement.
 * A `runAction` is the job its action says it is, and alone when there is no such action.
 */
export const GUI_REQUEST_JOBS: Readonly<Record<GuiRequestKind, GuiJob | null>> = {
  listEngagements: { lane: "beside" },
  listActions: { lane: "beside" },
  "evidence.list": { lane: "beside" },
  "evidence.detail": { lane: "beside" },
  "evidence.check": { lane: "beside" },
  ask: { lane: "beside", turn: "ask" },
  unlock: { lane: "alone", turn: "unlock" },
  createEngagement: { lane: "alone" },
  destroyEngagement: { lane: "alone" },
  runAction: { lane: "alone" },
  cancel: null,
  answerPrompt: null,
  "review.decide": null,
  "review.details": null,
  "review.close": null,
  activity: null,
  clearConversation: null,
  "update.check": null,
  setIdleMinutes: null,
  setAssessor: null,
  lock: null,
  shutdown: null,
};

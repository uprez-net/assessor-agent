import type { FieldValues, GuiActionSpec, GuiJob } from "#src/schemas/gui-actions.ts";
import type { GuiRequestKind } from "#src/schemas/gui-requests.ts";

/**
 * What the desktop app may run at the same time on one engagement (#302). Defined once: the
 * sidecar refuses what conflicts, and the app says so beforehand.
 */
export const jobsConflict = (a: GuiJob, b: GuiJob): boolean =>
  a.lane === "alone" ||
  b.lane === "alone" ||
  (a.lane === "background" && b.lane === "background") ||
  (a.turn !== undefined && a.turn === b.turn);

/** Why work may not start beside what runs, and whether Stop ends that. */
export const stillRunning = (running: {
  readonly title: string;
  readonly cancellable: boolean;
}): string =>
  `"${running.title}" is still running. Wait for it to finish${running.cancellable ? ", or press Stop" : ""}, then try again.`;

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

/** What an action says of itself as a job. */
export type JobSpec = Pick<GuiActionSpec, "lane" | "turn" | "backgroundIf">;

/** A request, as far as it says which job it is. */
export interface JobRequest {
  readonly request: GuiRequestKind;
  readonly actionId?: string;
  readonly fields?: FieldValues;
}

/** The job `request` runs as, given the actions there are; null for a control request. */
export function jobOf(
  { request, actionId, fields }: JobRequest,
  actions: readonly (JobSpec & { readonly id: string })[],
): GuiJob | null {
  const action =
    request === "runAction" ? actions.find((candidate) => candidate.id === actionId) : undefined;
  if (action === undefined) return GUI_REQUEST_JOBS[request];
  const background = action.backgroundIf !== undefined && fields?.[action.backgroundIf] === true;
  return {
    lane: background ? "background" : (action.lane ?? "alone"),
    turn: action.turn ?? action.id,
  };
}

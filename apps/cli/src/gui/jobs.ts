import {
  type AaError,
  aaError,
  GUI_REQUEST_JOBS,
  type GuiJob,
  type GuiRequest,
  jobsConflict,
} from "@aa/core";
import { createShellStore, type ShellStore } from "@aa/ui";
import { bridgeStore } from "#src/gui/bridge.ts";
import type { Emit } from "#src/gui/channel.ts";
import { secretPrompter } from "#src/gui/secrets.ts";
import type { TuiAction } from "#src/tui/action.ts";
import { tuiPrompter } from "#src/tui/prompter.ts";
import type { Session } from "#src/tui/session.ts";
import type { WorkRunner } from "#src/tui/work.ts";

/**
 * A request in hand. Its work, prompts and secrets are its own, and every event they cause names
 * it, so jobs side by side never mix output, answer each other's prompts or see each other's
 * passphrase (#302).
 */
export interface OpenJob {
  readonly id: number;
  readonly job: GuiJob;
  readonly store: ShellStore;
  readonly runner: WorkRunner;
  readonly prompter: ReturnType<typeof secretPrompter>;
}

/** What `request` runs as, or null for a control request. */
export function jobOf(request: GuiRequest, actions: readonly TuiAction[]): GuiJob | null {
  const action =
    request.request === "runAction"
      ? actions.find((candidate) => candidate.id === request.actionId)
      : undefined;
  if (action === undefined) return GUI_REQUEST_JOBS[request.request];
  const { lane = "alone" } = action;
  const fields = request.request === "runAction" ? request.fields : {};
  return {
    lane: typeof lane === "function" ? lane(fields) : lane,
    turn: action.turn ?? action.id,
  };
}

/** Why a job may not start beside `other`: what is running, and whether Stop ends it. */
function refusalFor({ store }: OpenJob): AaError {
  const { busy } = store.get();
  const title = busy === null ? "Another request" : `"${busy.title}"`;
  const stop = busy?.cancellable === true ? ", or press Stop" : "";
  return aaError(
    "USER_CONFLICT",
    `${title} is still running. Wait for it to finish${stop}, then try again.`,
  );
}

/** The requests in hand, and which may start beside them. */
export function createJobs(
  emit: Emit,
  runnerIn: Session["runnerIn"],
  /** Whether the review screen is up. */
  reviewing: () => boolean,
) {
  const open = new Set<OpenJob>();
  /** True while something on screen waits for the assessor: the review, or a question. */
  const waiting = () => reviewing() || [...open].some(({ store }) => store.get().dialog !== null);
  /**
   * Whether `job` holds the idle lock back, so that the assessor can read what it answers. A
   * background job does not, nor does any while something waits: it would stay open to whoever
   * comes by.
   */
  const holdsIdle = ({ lane }: GuiJob) => lane !== "background" && !waiting();
  let ids = 0;
  /** Numbers entries and prompts across every job, so a prompt's id names one prompt. */
  const nextId = () => ++ids;

  return {
    /** Why `job` may not start now, or null when it may. */
    refusal(job: GuiJob): AaError | null {
      const other = [...open].find((running) => jobsConflict(running.job, job));
      return other === undefined ? null : refusalFor(other);
    },
    /** A view for request `id`, whose events name it; it counts as in hand once `start` has it. */
    view(id: number, job: GuiJob): OpenJob {
      const store = createShellStore({}, nextId);
      bridgeStore(store, (event) => emit({ ...event, requestId: id }));
      const prompter = secretPrompter(tuiPrompter(store));
      return { id, job, store, runner: runnerIn(store, () => holdsIdle(job)), prompter };
    },
    start: (job: OpenJob) => void open.add(job),
    /** Ends `job`: whatever secret it still holds is dropped. */
    end(job: OpenJob): void {
      open.delete(job);
      job.prompter.clear();
    },
    /** True while long work runs, which a lock waits for. */
    background: () => [...open].some(({ job }) => job.lane === "background"),
    /** True while an unlock is in hand: a lock must come after it. */
    unlocking: () => [...open].some(({ job }) => job.turn === "unlock"),
    /** True while a job works that the idle wait starts again for. */
    answering: () =>
      [...open].some(({ job, store }) => store.get().busy !== null && holdsIdle(job)),
    /** The job that asks prompt `promptId` now. */
    asking: (promptId: number) =>
      [...open].find(({ store }) => store.get().dialog?.id === promptId),
    /** Stops the job of request `id`, or every job that can stop. */
    cancel(id?: number): void {
      for (const job of open) if (id === undefined || job.id === id) job.runner.cancel();
    },
    /** Cancels every question in hand, and any a job goes on to ask: nobody is to answer them. */
    close(): void {
      for (const { store } of open) {
        store.set({ closed: true });
        store.cancelDialogs();
      }
    },
  };
}

export type Jobs = ReturnType<typeof createJobs>;

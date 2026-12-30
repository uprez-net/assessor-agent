import type {
  GuiActionSpec,
  GuiEvent,
  GuiEventOf,
  GuiJob,
  GuiLockReason,
  GuiPrompt,
  GuiTone,
} from "@aa/core";

/**
 * The webview's state: in memory only, never written to webview storage (decision 0010). The
 * sidecar's events change it through `applyEvent`, a pure function; the screens draw it. A lock
 * clears everything that came from the engagement.
 */

export type EngineState = "starting" | "running" | "stopped" | "missing" | "mismatch";

export interface Stage {
  readonly label: string;
  readonly startedAt: number;
  readonly endedAt?: number | undefined;
}

/** One job's work, as the work strip and panel show it. */
export interface WorkView {
  readonly title: string;
  readonly cancellable: boolean;
  readonly startedAt: number;
  readonly stages: readonly Stage[];
  readonly progress?: { readonly done: number; readonly total: number } | undefined;
  /** Stop was pressed: it stops after the step in hand. */
  readonly stopping: boolean;
}

/** A job in hand (#302). */
export interface JobView extends WorkView {
  /** The id of the request that started it, which Stop names; 0 when the engine gave none. */
  readonly id: number;
  /** What it may run beside. */
  readonly job: GuiJob;
}

/** One block of output: the CLI's text for a result, or a notice. */
export interface LogEntry {
  readonly id: number;
  /** The id of the request that caused it. */
  readonly from?: number | undefined;
  readonly title?: string | undefined;
  readonly text: string;
  readonly tone: GuiTone;
  readonly at: number;
}

export type Engagement = NonNullable<GuiEventOf<"header">["engagement"]>;

/** One question and what came back (P14-T9): `aa ask`'s report, or the refusal. */
export interface Turn {
  readonly id: number;
  readonly question: string;
  /** `aa ask --json`'s report once every quote is checked; undefined while it is asked. */
  readonly report?: unknown;
  readonly errors: readonly GuiEventOf<"error">[];
  readonly pending: boolean;
}

export interface AppState {
  readonly engine: {
    readonly state: EngineState;
    readonly restarted: boolean;
    readonly appVersion?: string | undefined;
    readonly sidecarVersion?: string | undefined;
    /** Why it did not start: the versions found, when they differ. */
    readonly detail?: string | undefined;
  };
  readonly dataRoot: string | null;
  /** The ISM releases the engine bundles, oldest first (#304). */
  readonly ismReleases: GuiEventOf<"ready">["ismReleases"];
  readonly engagement: Engagement | null;
  readonly segments: GuiEventOf<"header">["segments"];
  /** When the idle lock fires, in milliseconds since the epoch; null with none open. */
  readonly lockAt: number | null;
  /** Why the engagement last locked, until another opens. */
  readonly locked: GuiLockReason | null;
  readonly prompts: readonly GuiPrompt[];
  /** The jobs in hand, oldest first. */
  readonly jobs: readonly JobView[];
  readonly log: readonly LogEntry[];
  readonly review: { readonly title: string; readonly items: readonly unknown[] } | null;
  readonly actions: readonly GuiActionSpec[];
  /** The Ask conversation and the questions asked, for Up and Down: memory only, gone on lock. */
  readonly conversation: readonly Turn[];
}

/** The most log entries kept, as the terminal app keeps (`MAX_ENTRIES`). */
export const MAX_LOG = 400;

export const initialState: AppState = {
  engine: { state: "starting", restarted: false },
  dataRoot: null,
  ismReleases: [],
  engagement: null,
  segments: [],
  lockAt: null,
  locked: null,
  prompts: [],
  jobs: [],
  log: [],
  review: null,
  actions: [],
  conversation: [],
};

let logIds = 0;
const logged = (state: AppState, entry: Omit<LogEntry, "id">): AppState => ({
  ...state,
  log: [...state.log, { ...entry, id: ++logIds }].slice(-MAX_LOG),
});

/** Closes the active stage at `now`. */
const settle = (stages: readonly Stage[], now: number): Stage[] =>
  stages.map((stage) => (stage.endedAt === undefined ? { ...stage, endedAt: now } : stage));

/** The state with `change` made to the job of request `id`, if it is in hand. */
const inJob = (
  state: AppState,
  id: number | undefined,
  change: (job: JobView) => Partial<WorkView>,
): AppState => ({
  ...state,
  jobs: state.jobs.map((job) => (job.id === (id ?? 0) ? { ...job, ...change(job) } : job)),
});

/** The state after one event from the sidecar, received at `now` (milliseconds). */
export function applyEvent(state: AppState, event: GuiEvent, now: number): AppState {
  switch (event.event) {
    case "ready":
      return { ...state, dataRoot: event.dataRoot, ismReleases: event.ismReleases };
    case "header":
      return {
        ...state,
        engagement: event.engagement,
        segments: event.segments,
        ...(event.engagement !== null && { locked: null }),
      };
    case "locked":
      return {
        ...state,
        engagement: null,
        segments: [],
        lockAt: null,
        locked: event.reason,
        prompts: [],
        review: null,
        log: [],
        conversation: [],
      };
    case "idleTick":
      return { ...state, lockAt: now + event.secondsLeft * 1000 };
    case "prompt": {
      const others = state.prompts.filter((p) => p.promptId !== event.prompt.promptId);
      return { ...state, prompts: [...others, event.prompt] };
    }
    case "promptClosed":
      return { ...state, prompts: state.prompts.filter((p) => p.promptId !== event.promptId) };
    case "work":
      return {
        ...state,
        jobs: [
          ...state.jobs,
          {
            id: event.requestId ?? 0,
            job: event.job ?? { lane: "alone" },
            title: event.title,
            cancellable: event.cancellable,
            startedAt: now,
            stages: [],
            stopping: false,
          },
        ],
      };
    case "stage":
      return inJob(state, event.requestId, ({ stages }) => ({
        stages: [...settle(stages, now), { label: event.label, startedAt: now }],
      }));
    case "progress":
      return inJob(state, event.requestId, () => ({
        progress: { done: event.done, total: event.total },
      }));
    case "workEnded":
      return { ...state, jobs: state.jobs.filter((job) => job.id !== (event.requestId ?? 0)) };
    case "output":
    case "notice":
      return logged(state, {
        from: event.requestId,
        ...(event.event === "output" && { title: event.title }),
        text: event.text,
        tone: event.tone,
        at: now,
      });
    case "review":
      return { ...state, review: { title: event.title, items: event.items } };
    case "reviewClosed":
      return { ...state, review: null };
    case "actions":
      return { ...state, actions: event.items };
    default:
      return state;
  }
}

/** Stop was pressed on the job of request `id`. */
export const stopping = (state: AppState, id: number): AppState =>
  inJob(state, id, ({ cancellable }) => (cancellable ? { stopping: true } : {}));

import {
  type AaError,
  aaError,
  type GuiLockReason,
  type GuiRequest,
  jobOf,
  type LockReason,
} from "@aa/core";
import { createShellStore, type ShellStore } from "@aa/ui";
import { actionsWithChoices } from "#src/controls/releases.ts";
import { guiActionSpec } from "#src/gui/catalog.ts";
import { type Emit, errorEvent } from "#src/gui/channel.ts";
import { createJobs, type Jobs, type OpenJob } from "#src/gui/jobs.ts";
import { guiReview } from "#src/gui/review.ts";
import type { CommandDeps } from "#src/program.ts";
import type { AppControls, ReportTarget, TuiAction } from "#src/tui/action.ts";
import { warningText } from "#src/tui/deps.ts";
import { headerOf } from "#src/tui/header.ts";
import { createSession, type Session } from "#src/tui/session.ts";
import type { WorkRunner } from "#src/tui/work.ts";
import { installUpdate } from "#src/update/flow.ts";

export interface GuiOptions {
  readonly deps: CommandDeps;
  readonly dataRoot: string;
  readonly idleMinutes: number;
  readonly actions: readonly TuiAction[];
  readonly emit: Emit;
  /** Called once the sidecar has locked the engagement and should exit. */
  readonly onExit: () => void;
}

/** What one request is given: the session, its own view, and where its results and refusals go. */
export interface RequestContext {
  readonly id: number;
  readonly store: ShellStore;
  readonly session: Session;
  /** Runs this request's work and shows it in its own view. */
  readonly runner: WorkRunner;
  /** Every request in hand: which one asks a prompt, and what Stop ends. */
  readonly jobs: Jobs;
  readonly deps: CommandDeps & Pick<OpenJob, "prompter">;
  readonly options: GuiOptions;
  readonly review: ReturnType<typeof guiReview>;
  readonly app: AppControls;
  /** Aborted when the sidecar shuts down, so a request in the background never holds it open. */
  readonly ending: AbortSignal;
  /** Where `report` sends a result as data, tagged with `actionId`. */
  target(actionId: string): ReportTarget;
  fail(error: AaError): void;
  emitHeader(): void;
  /** Sends the actions, each form's choices filled in for the engagement open; `requestId` when asked. */
  emitActions(requestId?: number): void;
  /** Locks the engagement once the work in hand has ended; `reason` is what the app is told. */
  lockLater(reason: GuiLockReason): void;
  /** Locks the engagement now (nothing runs beside a request that may call this). */
  lock(reason: GuiLockReason): Promise<void>;
  /** The names of the engagements unlocked this session, by id: what a destroy may be confirmed with. */
  readonly names: Map<string, string>;
}

export type Handler = (request: GuiRequest, context: RequestContext) => Promise<void>;

type RequestOf<K extends GuiRequest["request"]> = Extract<GuiRequest, { request: K }>;

/** A handler for one kind of request, typed by its kind. */
export const on =
  <K extends GuiRequest["request"]>(
    body: (request: RequestOf<K>, context: RequestContext) => Promise<void>,
  ): Handler =>
  (request, context) =>
    body(request as RequestOf<K>, context);

/** Lock reasons as the audit log records them. */
const AUDITED: Readonly<Record<GuiLockReason, LockReason>> = {
  user: "manual",
  switch: "manual",
  destroy: "manual",
  idle: "idle",
  exit: "exit",
};

const busy = (message: string) => aaError("USER_CONFLICT", message);

/** Said when a lock waits for a background job, and to every request until it has locked. */
export const LOCKING =
  "The engagement locks as soon as the work in hand has ended. To lock it sooner, press Stop if it is shown.";

/**
 * The desktop sidecar (`aa __gui`, P14-T2): a second front end over the terminal app's pieces.
 * It holds one engagement open behind the idle lock (the shared `Session`), runs jobs side by
 * side where they do not conflict (`jobsConflict`, #302), each in a shell store of its own (every
 * dialog a `prompt` event), and runs the action registry's own code, so each action has its `aa`
 * command's checks, audit records and refusals. `handle` takes one parsed request; `inputClosed`
 * locks the engagement and ends.
 */
export function createGuiSidecar(options: GuiOptions, handlers: Readonly<Record<string, Handler>>) {
  const { emit } = options;
  const store = createShellStore();
  let lockReason: GuiLockReason = "user";
  let exiting = false;
  const ending = new AbortController();
  const names = new Map<string, string>();

  const review = guiReview({
    opened: (title, items) => emit({ event: "review", title, items: [...items] }),
    closed: () => emit({ event: "reviewClosed" }),
    locking: () => session.waiting(),
  });
  const depsIn = (view: Pick<OpenJob, "store" | "prompter">) => ({
    ...options.deps,
    prompter: view.prompter,
    warn: (line: string) =>
      void view.store.append({ kind: "notice", text: warningText(line), tone: "warning" }),
    reviewTerminal: review,
  });

  const emitHeader = () => {
    const opened = session.opened();
    const header = headerOf(opened, session.name());
    emit({
      event: "header",
      engagement:
        opened === null
          ? null
          : {
              id: opened.manifest.id,
              name: header.title,
              classification: opened.manifest.classification,
              ismVersion: opened.manifest.ismVersion,
            },
      segments: header.segments.map(({ label, value, tone }) => ({
        label,
        value,
        ...(tone !== undefined && { tone }),
      })),
    });
  };

  const emitActions = (requestId?: number) =>
    emit({
      event: "actions",
      ...(requestId !== undefined && { requestId }),
      items: actionsWithChoices(options.actions, options.deps, session.opened()).map(guiActionSpec),
    });

  const session: Session = createSession({
    store,
    deps: options.deps,
    dataRoot: options.dataRoot,
    idleMinutes: options.idleMinutes,
    timer: options.deps.timer,
    now: () => options.deps.clock.now().epochMilliseconds,
    hooks: {
      afterLock(reason, closed) {
        review.close();
        store.clear();
        if (!closed.ok) emit(errorEvent(closed.error));
        emit({ event: "locked", reason: reason === "idle" ? "idle" : lockReason });
        lockReason = "user";
        emitActions();
        emitHeader();
      },
      idleWaits: () => jobs.answering(),
      onIdle: () => {
        // A lock already asked for keeps its own reason.
        if (!session.waiting()) lockLater("idle");
      },
      onLockAt: (lockAt) => {
        if (lockAt === null) return;
        const now = options.deps.clock.now().epochMilliseconds;
        emit({ event: "idleTick", secondsLeft: Math.max(0, Math.round((lockAt - now) / 1000)) });
      },
    },
  });

  const jobs = createJobs(emit, session.runnerIn, review.open);

  async function lockAs(reason: GuiLockReason): Promise<void> {
    lockReason = reason;
    await session.lockNow(AUDITED[reason]);
  }
  /**
   * What waits for the assessor (a question, the review screen) closes at once, and other work is
   * left to end, with nothing new beside it: so an idle lock leaves nothing open to whoever comes by.
   */
  function lockLater(reason: GuiLockReason): void {
    if (exiting || (session.opened() === null && !jobs.unlocking())) return;
    jobs.close();
    review.close();
    if (jobs.background()) emit({ event: "notice", text: LOCKING, tone: "info" });
    session.later(() => lockAs(reason));
  }

  /** Locks the engagement (reason exit) and ends the sidecar, once the work in hand has ended. */
  function shutdown(): void {
    if (exiting) return;
    exiting = true;
    ending.abort();
    jobs.close();
    review.close();
    jobs.cancel();
    session.later(async () => {
      await lockAs("exit");
      options.onExit();
    });
  }

  const appFor = (runner: WorkRunner): AppControls => ({
    refreshHeader: emitHeader,
    lock: (reason = "manual") => lockLater(reason === "idle" ? "idle" : "user"),
    switchEngagement: () => lockLater("switch"),
    destroyEngagement: () => lockLater("destroy"),
    showView: async () => undefined,
    idleLocksReview: true,
    installUpdate: (ready, ended) =>
      session.later(async () => {
        await lockAs("user");
        await runner.run(`Installing version ${ready.version}`, false, async (work) => {
          work.stage("Running the installer, which may ask for an administrator's password");
          const { dataRoot, deps: host } = options;
          const run = { asks: "dialog", dataRoot, env: host.env } as const;
          ended(await installUpdate(ready, host.updates, run));
        });
      }),
    quit: shutdown,
  });

  const contextFor = ({ id, runner, ...view }: OpenJob): RequestContext => ({
    id,
    store: view.store,
    session,
    runner,
    jobs,
    deps: depsIn(view),
    options,
    review,
    app: appFor(runner),
    ending: ending.signal,
    target: (actionId) => ({
      store: view.store,
      results: (title, value) =>
        emit({
          event: "result",
          requestId: id,
          actionId,
          title,
          data: JSON.parse(JSON.stringify(value ?? null)),
        }),
      failures: (_title, error) => emit(errorEvent(error, id)),
    }),
    fail: (error) => emit(errorEvent(error, id)),
    emitHeader,
    emitActions,
    lockLater,
    lock: lockAs,
    names,
  });

  return {
    store,
    session,
    async handle(request: GuiRequest): Promise<void> {
      const refuse = (error: AaError) => {
        emit(errorEvent(error, request.id));
        emit({ event: "done", requestId: request.id });
      };
      if (exiting && request.request !== "shutdown") {
        return refuse(busy("The sidecar is shutting down"));
      }
      if (request.request === "shutdown") {
        shutdown();
        emit({ event: "done", requestId: request.id });
        return;
      }
      const job = jobOf(request, options.actions);
      if (job !== null) {
        const refusal = session.waiting() ? busy(LOCKING) : jobs.refusal(job);
        if (refusal !== null) return refuse(refusal);
      }
      const view = jobs.view(request.id, job ?? { lane: "beside" });
      if (job !== null) jobs.start(view);
      try {
        const handler = handlers[request.request];
        if (handler !== undefined) await handler(request, contextFor(view));
      } finally {
        jobs.end(view);
      }
      emit({ event: "done", requestId: request.id });
    },
    /** stdin closed: the app is gone, so the engagement locks (audited) and the sidecar ends. */
    inputClosed: shutdown,
  };
}

export type GuiSidecar = ReturnType<typeof createGuiSidecar>;

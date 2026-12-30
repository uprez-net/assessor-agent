import {
  type AaError,
  aaError,
  GUI_CONTROL_REQUESTS,
  type GuiLockReason,
  type GuiRequest,
  type LockReason,
} from "@aa/core";
import { createShellStore, type ShellStore } from "@aa/ui";
import { actionsWithChoices } from "#src/controls/releases.ts";
import { bridgeStore } from "#src/gui/bridge.ts";
import { guiActionSpec } from "#src/gui/catalog.ts";
import { type Emit, errorEvent } from "#src/gui/channel.ts";
import { guiReview } from "#src/gui/review.ts";
import { secretPrompter } from "#src/gui/secrets.ts";
import type { CommandDeps } from "#src/program.ts";
import type { AppControls, ReportTarget, TuiAction } from "#src/tui/action.ts";
import { warningText } from "#src/tui/deps.ts";
import { headerOf } from "#src/tui/header.ts";
import { tuiPrompter } from "#src/tui/prompter.ts";
import { createSession, type Session } from "#src/tui/session.ts";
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

/** What one request is given: the session, and where its results and refusals go. */
export interface RequestContext {
  readonly id: number;
  readonly store: ShellStore;
  readonly session: Session;
  readonly deps: CommandDeps & { readonly prompter: ReturnType<typeof secretPrompter> };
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
  /** Locks the engagement now (no work runs while a request that may call this is handled). */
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

/** The refusal of a second request while one is in hand: the app waits, or presses Stop. */
export const GUI_BUSY = "Wait for the work in hand to finish, or press Stop if it can be stopped.";

/**
 * The desktop sidecar (`aa __gui`, P14-T2): a second front end over the terminal app's pieces.
 * It holds one engagement open behind the idle lock (the shared `Session`), runs one piece of
 * work at a time, drives the same shell store (every dialog a `prompt` event), and runs the
 * action registry's own code, so each action has its `aa` command's checks, audit records and
 * refusals. `handle` takes one parsed request; `inputClosed` locks the engagement and ends.
 */
export function createGuiSidecar(options: GuiOptions, handlers: Readonly<Record<string, Handler>>) {
  const { emit } = options;
  const store = createShellStore();
  bridgeStore(store, emit);
  let lockReason: GuiLockReason = "user";
  let exiting = false;
  const ending = new AbortController();
  /** True while a request that is not a control request is being handled: one at a time. */
  let inHand = false;
  const names = new Map<string, string>();

  const review = guiReview({
    opened: (title, items) => emit({ event: "review", title, items: [...items] }),
    closed: () => emit({ event: "reviewClosed" }),
  });
  const prompter = secretPrompter(tuiPrompter(store));
  const deps = {
    ...options.deps,
    prompter,
    warn: (line: string) =>
      void store.append({ kind: "notice", text: warningText(line), tone: "warning" }),
    reviewTerminal: review,
  };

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
    deps,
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
      onIdle: () => void lockAs("idle"),
      onLockAt: (lockAt) => {
        if (lockAt === null) return;
        const now = options.deps.clock.now().epochMilliseconds;
        emit({ event: "idleTick", secondsLeft: Math.max(0, Math.round((lockAt - now) / 1000)) });
      },
    },
  });

  async function lockAs(reason: GuiLockReason): Promise<void> {
    lockReason = reason;
    await session.lockNow(AUDITED[reason]);
  }
  const lockLater = (reason: GuiLockReason) => session.later(() => lockAs(reason));

  /** Locks the engagement (reason exit) and ends the sidecar, once the work in hand has ended. */
  function shutdown(): void {
    if (exiting) return;
    exiting = true;
    ending.abort();
    store.cancelDialogs();
    review.close();
    session.runner.cancel();
    session.later(async () => {
      await lockAs("exit");
      options.onExit();
    });
  }

  const app: AppControls = {
    refreshHeader: emitHeader,
    lock: (reason = "manual") => lockLater(reason === "idle" ? "idle" : "user"),
    switchEngagement: () => lockLater("switch"),
    destroyEngagement: () => lockLater("destroy"),
    showView: async () => undefined,
    installUpdate: (ready, ended) =>
      session.later(async () => {
        await lockAs("user");
        await session.runner.run(`Installing version ${ready.version}`, false, async (work) => {
          work.stage("Running the installer, which may ask for an administrator's password");
          const { dataRoot, deps: host } = options;
          const run = { asks: "dialog", dataRoot, env: host.env } as const;
          ended(await installUpdate(ready, host.updates, run));
        });
      }),
    quit: shutdown,
  };

  const contextFor = (id: number): RequestContext => ({
    id,
    store,
    session,
    deps,
    options,
    review,
    app,
    ending: ending.signal,
    target: (actionId) => ({
      store,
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
      const refuse = (message: string) => {
        emit(errorEvent(busy(message), request.id));
        emit({ event: "done", requestId: request.id });
      };
      if (exiting && request.request !== "shutdown") return refuse("The sidecar is shutting down");
      if (request.request === "shutdown") {
        shutdown();
        emit({ event: "done", requestId: request.id });
        return;
      }
      const control = GUI_CONTROL_REQUESTS.has(request.request);
      if (!control && (inHand || session.runner.running())) return refuse(GUI_BUSY);
      if (!control) inHand = true;
      try {
        const handler = handlers[request.request];
        if (handler !== undefined) await handler(request, contextFor(request.id));
      } finally {
        if (!control) {
          inHand = false;
          prompter.clear();
        }
      }
      emit({ event: "done", requestId: request.id });
    },
    /** stdin closed: the app is gone, so the engagement locks (audited) and the sidecar ends. */
    inputClosed: shutdown,
  };
}

export type GuiSidecar = ReturnType<typeof createGuiSidecar>;

import type { LockReason, Result, TimerPort } from "@aa/core";
import type { ShellStore } from "@aa/ui";
import { type IdleTimer, startIdleTimer } from "#src/engagement/idle.ts";
import { closeEngagement, type OpenEngagement } from "#src/engagement/session.ts";
import type { CommandDeps } from "#src/program.ts";
import type { ActionContext, AppControls, ReportTarget, Work } from "#src/tui/action.ts";
import { stagedDeps } from "#src/tui/deps.ts";
import { type WorkRunner, workRunner } from "#src/tui/work.ts";

/** How often input moves the lock countdown on screen; the timer itself restarts on every input. */
const LOCK_REFRESH_MS = 1_000;

export const BUSY = "Wait for the work in hand to finish, or press Esc if it can be stopped.";
export const NEEDS_ENGAGEMENT = "Unlock an engagement first.";

/** What a front end does when the session changes. */
export interface SessionHooks {
  /** The engagement locked (audited, the keys dropped): clear every view and say why. */
  afterLock(reason: LockReason, closed: Result<unknown>): void;
  /** Whether the idle wait starts again for the work in hand; without it, for any work. */
  idleWaits?(): boolean;
  /** The idle lock fired: lock, once any work `idleWaits` let pass has ended (`later`). */
  onIdle(): void;
  /** When the idle lock fires, in milliseconds since the epoch; null with no engagement open. */
  onLockAt(lockAt: number | null): void;
}

/** Where one piece of work shows, and the command dependencies that go with it. */
export interface SessionView extends ReportTarget {
  /** The front end's: its prompter and where warnings go. */
  readonly deps: CommandDeps;
}

export interface SessionOptions extends SessionView {
  readonly dataRoot: string;
  readonly idleMinutes: number;
  readonly timer: TimerPort;
  readonly now: () => number;
  readonly hooks: SessionHooks;
}

/**
 * One engagement held open behind the idle lock, and the work on it: what the terminal app (P12),
 * which runs one piece at a time, and the desktop sidecar (P14-T2), which runs jobs side by side
 * (#302), share. Lock, switch, destroy and quit wait for all of it to end (`later`), so work is
 * never cut off by its own request or another's, and work never locks under itself: the idle wait
 * starts again until it ends, where `idleWaits` says so.
 */
export interface Session {
  opened(): OpenEngagement | null;
  /** The engagement's name, from its encrypted row, while it is open. */
  name(): string | null;
  /** Runs one piece of work in the session's own view (`runnerIn`). */
  readonly runner: WorkRunner;
  /**
   * A runner whose work shows in `store`; what waits (`later`) runs once all work has ended. The
   * idle wait starts again as its work ends, unless `restartsIdle` says not.
   */
  runnerIn(store: ShellStore, restartsIdle?: () => boolean): WorkRunner;
  /** Holds `engagement` open and arms the idle lock. */
  enter(engagement: OpenEngagement, name: string): void;
  /** Drops the session: dialogs cancelled, the lock audited, the keys dropped. Its id, or null. */
  lockNow(reason: LockReason): Promise<string | null>;
  /** Runs `step` now, or once the work in hand has ended. */
  later(step: () => Promise<void>): void;
  /** True while a `later` step waits: no new work should start. */
  waiting(): boolean;
  /** Input from the assessor: the idle lock's wait starts again. */
  touch(): void;
  idleMinutes(): number;
  /** A new idle delay, from the next input on. */
  setIdleMinutes(minutes: number): void;
  /** Answers kept for this session only (the assessor's name), never written anywhere. */
  readonly remembered: Map<string, string>;
  /** Why new work may not start now (`BUSY`, `NEEDS_ENGAGEMENT`), or null when it may. */
  refusal(needsEngagement: boolean): string | null;
  /** What an action is given for one piece of work, shown in `view` (the session's by default). */
  contextFor(work: Work, app: AppControls, view?: SessionView): ActionContext;
}

export function createSession(options: SessionOptions): Session {
  const { store, hooks, now } = options;
  const active = new Set<WorkRunner>();
  const running = () => active.size > 0;
  const remembered = new Map<string, string>();
  let minutes = options.idleMinutes;
  let opened: OpenEngagement | null = null;
  let name: string | null = null;
  let idle: IdleTimer | null = null;
  let afterWork: (() => Promise<void>) | null = null;
  let lastLockRefresh = 0;

  const refreshLock = () => {
    lastLockRefresh = now();
    // A lock that waits for work comes when that ends, not after another idle wait.
    const counting = idle !== null && afterWork === null;
    hooks.onLockAt(counting ? lastLockRefresh + minutes * 60_000 : null);
  };
  const stopIdle = () => {
    idle?.stop();
    idle = null;
  };
  const armIdle = () => {
    stopIdle();
    const waits = hooks.idleWaits ?? running;
    idle = startIdleTimer(minutes, () => (waits() ? armIdle() : hooks.onIdle()), options.timer);
    refreshLock();
  };

  function runnerIn(view: ShellStore, restartsIdle = () => true): WorkRunner {
    const base = workRunner(view, now);
    return {
      running: base.running,
      cancel: base.cancel,
      async run(title, cancellable, body) {
        active.add(base);
        await base.run(title, cancellable, body);
        active.delete(base);
        if (idle !== null && restartsIdle()) {
          idle.touch();
          refreshLock();
        }
        if (running()) return;
        const next = afterWork;
        afterWork = null;
        if (next !== null) await next();
      },
    };
  }

  return {
    opened: () => opened,
    name: () => name,
    runner: runnerIn(store),
    runnerIn,
    enter(engagement, engagementName) {
      opened = engagement;
      name = engagementName;
      armIdle();
    },
    async lockNow(reason) {
      const current = opened;
      if (current === null) return null;
      opened = null;
      name = null;
      stopIdle();
      store.cancelDialogs();
      const closed = await closeEngagement(current, reason);
      hooks.onLockAt(null);
      hooks.afterLock(reason, closed);
      return current.manifest.id;
    },
    later(step) {
      if (running()) afterWork = step;
      else void step();
    },
    waiting: () => afterWork !== null,
    touch() {
      idle?.touch();
      if (idle !== null && now() - lastLockRefresh >= LOCK_REFRESH_MS) refreshLock();
    },
    idleMinutes: () => minutes,
    setIdleMinutes(next) {
      minutes = next;
      if (idle !== null) armIdle();
    },
    remembered,
    refusal(needsEngagement) {
      if (running()) return BUSY;
      if (needsEngagement && opened === null) return NEEDS_ENGAGEMENT;
      return null;
    },
    contextFor: (work, app, view = options) => ({
      store: view.store,
      results: view.results,
      failures: view.failures,
      deps: stagedDeps(view.deps, work),
      dataRoot: options.dataRoot,
      opened,
      work,
      app,
      remembered,
    }),
  };
}

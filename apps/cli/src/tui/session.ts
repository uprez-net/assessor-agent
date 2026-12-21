import type { LockReason, Result, TimerPort } from "@aa/core";
import type { ShellStore } from "@aa/ui";
import { type IdleTimer, startIdleTimer } from "#src/engagement/idle.ts";
import { closeEngagement, type OpenEngagement } from "#src/engagement/session.ts";
import type { CommandDeps } from "#src/program.ts";
import type { ActionContext, AppControls, ResultSink, Work } from "#src/tui/action.ts";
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
  /** The idle lock fired with no work running: lock, then show the locked screen. */
  onIdle(): void;
  /** When the idle lock fires, in milliseconds since the epoch; null with no engagement open. */
  onLockAt(lockAt: number | null): void;
}

export interface SessionOptions {
  readonly store: ShellStore;
  /** The command dependencies of the front end: its prompter and where warnings go. */
  readonly deps: CommandDeps;
  readonly dataRoot: string;
  readonly idleMinutes: number;
  readonly timer: TimerPort;
  readonly now: () => number;
  readonly hooks: SessionHooks;
}

/**
 * One engagement held open behind the idle lock, and one piece of work at a time: what the
 * terminal app (P12) and the desktop sidecar (P14-T2) share. Lock, switch, destroy and quit wait
 * for the work in hand to end (`later`), so work is never cut off by its own request, and work
 * never locks under itself: the idle wait starts again until it ends.
 */
export interface Session {
  opened(): OpenEngagement | null;
  /** The engagement's name, from its encrypted row, while it is open. */
  name(): string | null;
  /** Runs one piece of work; what waited for it (`later`) runs once it has ended. */
  readonly runner: WorkRunner;
  /** Holds `engagement` open and arms the idle lock. */
  enter(engagement: OpenEngagement, name: string): void;
  /** Drops the session: dialogs cancelled, the lock audited, the keys dropped. Its id, or null. */
  lockNow(reason: LockReason): Promise<string | null>;
  /** Runs `step` now, or once the work in hand has ended. */
  later(step: () => Promise<void>): void;
  /** Input from the assessor: the idle lock's wait starts again. */
  touch(): void;
  idleMinutes(): number;
  /** A new idle delay, from the next input on. */
  setIdleMinutes(minutes: number): void;
  /** Answers kept for this session only (the assessor's name), never written anywhere. */
  readonly remembered: Map<string, string>;
  /** Why new work may not start now (`BUSY`, `NEEDS_ENGAGEMENT`), or null when it may. */
  refusal(needsEngagement: boolean): string | null;
  /** What an action is given for one piece of work. */
  contextFor(work: Work, app: AppControls, results?: ResultSink): ActionContext;
}

export function createSession(options: SessionOptions): Session {
  const { store, deps, hooks, now } = options;
  const base = workRunner(store, now);
  const remembered = new Map<string, string>();
  let minutes = options.idleMinutes;
  let opened: OpenEngagement | null = null;
  let name: string | null = null;
  let idle: IdleTimer | null = null;
  let afterWork: (() => Promise<void>) | null = null;
  let lastLockRefresh = 0;

  const refreshLock = () => {
    lastLockRefresh = now();
    hooks.onLockAt(idle === null ? null : lastLockRefresh + minutes * 60_000);
  };
  const stopIdle = () => {
    idle?.stop();
    idle = null;
  };
  const armIdle = () => {
    stopIdle();
    idle = startIdleTimer(
      minutes,
      () => (base.running() ? armIdle() : hooks.onIdle()),
      options.timer,
    );
    refreshLock();
  };

  async function run(title: string, cancellable: boolean, body: Parameters<WorkRunner["run"]>[2]) {
    await base.run(title, cancellable, body);
    idle?.touch();
    if (idle !== null) refreshLock();
    const next = afterWork;
    afterWork = null;
    if (next !== null) await next();
  }
  const runner: WorkRunner = { running: base.running, cancel: base.cancel, run };

  return {
    opened: () => opened,
    name: () => name,
    runner,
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
      if (base.running()) afterWork = step;
      else void step();
    },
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
      if (base.running()) return BUSY;
      if (needsEngagement && opened === null) return NEEDS_ENGAGEMENT;
      return null;
    },
    contextFor: (work, app, results) => ({
      store,
      results,
      deps: stagedDeps(deps, work),
      dataRoot: options.dataRoot,
      opened,
      work,
      app,
      remembered,
    }),
  };
}

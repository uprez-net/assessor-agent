import type { LockReason } from "@aa/core";
import type { FieldValues, ShellController, ShellStore, ShellView } from "@aa/ui";
import { type IdleTimer, startIdleTimer } from "#src/engagement/idle.ts";
import { closeEngagement, type OpenEngagement } from "#src/engagement/session.ts";
import type { CommandDeps } from "#src/program.ts";
import type { ActionContext, AppControls, TuiAction, Work } from "#src/tui/action.ts";
import { chat } from "#src/tui/chat.ts";
import { appDeps, stagedDeps } from "#src/tui/deps.ts";
import { headerOf } from "#src/tui/header.ts";
import { createInto, destroyFlow, unlockInto } from "#src/tui/lifecycle.ts";
import { afterFailedUnlock, type Next, pickEngagement, unlockMenu } from "#src/tui/picker.ts";
import { type GuidedSetup, guidedSetup } from "#src/tui/setup-flow.ts";
import { type WorkRunner, workRunner } from "#src/tui/work.ts";

export interface TuiOptions {
  readonly dataRoot: string;
  /** `--engagement`: open this one first; without it the app starts at the picker. */
  readonly engagement: string | undefined;
  /** The idle lock's delay (`AA_IDLE_LOCK_MINUTES`, else 15). */
  readonly idleMinutes: number;
  readonly actions: readonly TuiAction[];
  /** `aa setup`: the guided setup runs first, then the picker or the new-engagement wizard. */
  readonly setup?: Omit<GuidedSetup, "offerCreate"> | undefined;
}

export interface TuiApp {
  readonly controller: ShellController;
  /** Starts at the picker, or unlocks `--engagement`; the app then runs until it is closed. */
  start(): void;
}

export const PLACEHOLDER = "Ask about the evidence, or type / for commands";
const BUSY = "Wait for the work in hand to finish, or press Esc if it can be stopped.";
const NEEDS_ENGAGEMENT = "Unlock an engagement first.";
/** How often a key moves the lock countdown on screen; the timer itself restarts on every key. */
const LOCK_REFRESH_MS = 1_000;

/**
 * The interactive app (P12): one engagement held open for the whole session, as `aa review`
 * already does, behind the idle lock (P6-T4). The assessor asks questions in the input box and
 * runs every command from the palette, a slash command or a shortcut; each runs the CLI's own
 * code, so what is audited, checked and refused is exactly what the command does. The model never
 * writes or decides: it only proposes and answers, as everywhere else (P1).
 */
export function createTuiApp(store: ShellStore, base: CommandDeps, options: TuiOptions): TuiApp {
  const now = () => base.clock.now().epochMilliseconds;
  const runner = workRunner(store, now);
  const lockDelay = options.idleMinutes * 60_000;
  let opened: OpenEngagement | null = null;
  let name: string | null = null;
  let idle: IdleTimer | null = null;
  let viewDone: (() => void) | null = null;
  let afterWork: (() => Promise<void>) | null = null;
  let lastLockRefresh = 0;
  const remembered = new Map<string, string>();

  const notice = (text: string, tone: "warning" | "error" | "info" = "info") =>
    void store.append({ kind: "notice", text, tone });

  const showView = (view: ShellView) =>
    new Promise<void>((resolve) => {
      viewDone = resolve;
      store.set({ view });
    });
  const deps = appDeps(base, store, showView);

  const refreshLock = () => {
    lastLockRefresh = now();
    store.set({ lockAt: idle === null ? null : lastLockRefresh + lockDelay });
  };
  const stopIdle = () => {
    idle?.stop();
    idle = null;
  };
  // Work never locks under itself: the wait starts again until it ends, as a key would.
  const armIdle = () => {
    stopIdle();
    idle = startIdleTimer(
      options.idleMinutes,
      () => (runner.running() ? armIdle() : void lockNow("idle")),
      base.timer,
    );
    refreshLock();
  };

  const showNoEngagement = () => {
    store.set({
      header: headerOf(null, null),
      actions: options.actions.filter((action) => action.engagement === false),
      placeholder: null,
      lockAt: null,
      view: { kind: "main" },
    });
  };

  function enterWorkspace(engagement: OpenEngagement, engagementName: string): void {
    opened = engagement;
    name = engagementName;
    store.clear();
    store.set({
      header: headerOf(engagement, engagementName),
      actions: options.actions,
      placeholder: PLACEHOLDER,
      view: { kind: "main" },
    });
    notice(
      `Unlocked ${engagementName} with the ${engagement.via}. Ask about the evidence, or type / for commands. Ctrl-K lists every action and ? shows the keys.`,
      "info",
    );
    if (engagement.keychainError !== null) {
      notice(`The OS keychain did not unlock it: ${engagement.keychainError.message}`, "warning");
    }
    armIdle();
  }

  /** Drops the session: audited, the store closed and the keys dropped; then a clear screen. */
  async function lockNow(reason: LockReason): Promise<string | null> {
    const current = opened;
    if (current === null) return null;
    opened = null;
    name = null;
    stopIdle();
    store.cancelDialogs();
    const closed = await closeEngagement(current, reason);
    store.clear();
    showNoEngagement();
    if (!closed.ok) notice(`${closed.error.message} (${closed.error.code})`, "error");
    if (reason === "idle") {
      notice(`Locked after ${options.idleMinutes} minutes without a key.`, "warning");
    }
    return current.manifest.id;
  }

  /** The engagement picker, the unlock and the new-engagement wizard, until one is open. */
  async function home(first: Next): Promise<void> {
    let next = first;
    while (!store.get().closed) {
      if (next.kind === "quit") return quit();
      if (next.kind === "pick") {
        next = await pickEngagement(store, options.dataRoot);
      } else if (next.kind === "new") {
        next = await createInto(store, work, options.dataRoot, deps);
      } else {
        const unlocked = await unlockInto(work, options.dataRoot, next.id, next.method, deps);
        // Quit while it unlocked: the keys are dropped at once, never held by a closed app.
        if (unlocked.ok && store.get().closed) {
          await closeEngagement(unlocked.value.opened, "exit");
          return;
        }
        if (unlocked.ok) return enterWorkspace(unlocked.value.opened, unlocked.value.name);
        next = await afterFailedUnlock(store, next.id, unlocked.error);
      }
    }
  }

  async function lockThen(reason: "manual" | "idle"): Promise<void> {
    const id = await lockNow(reason);
    if (id === null) return;
    const why =
      reason === "idle"
        ? "It locked itself while you were away; the keys are out of memory."
        : "Locked: the keys are out of memory.";
    await home(await unlockMenu(store, id, why));
  }

  async function switchNow(): Promise<void> {
    await lockNow("manual");
    await home({ kind: "pick" });
  }

  async function destroyNow(): Promise<void> {
    const id = await lockNow("manual");
    if (id === null) return;
    const destroyed = await destroyFlow(store, work, options.dataRoot, id, deps);
    await home(destroyed ? { kind: "pick" } : await unlockMenu(store, id, "Not destroyed."));
  }

  async function quitNow(): Promise<void> {
    store.cancelDialogs();
    runner.cancel();
    await lockNow("exit");
    store.set({ closed: true });
  }

  // Lock, switch, destroy and quit wait for the action that asked for them to end.
  const later = (step: () => Promise<void>) => {
    if (runner.running()) afterWork = step;
    else void step();
  };

  const app: AppControls = {
    refreshHeader: () => {
      if (opened !== null) store.set({ header: headerOf(opened, name) });
    },
    lock: (reason = "manual") => later(() => lockThen(reason)),
    switchEngagement: () => later(switchNow),
    destroyEngagement: () => later(destroyNow),
    showView,
    quit,
  };

  // Esc's stop first, so Ctrl-D does not wait for an ingest to finish.
  function quit(): void {
    runner.cancel();
    later(quitNow);
  }

  async function runWork(
    title: string,
    cancellable: boolean,
    body: Parameters<typeof runner.run>[2],
  ) {
    await runner.run(title, cancellable, body);
    idle?.touch();
    if (idle !== null) refreshLock();
    const next = afterWork;
    afterWork = null;
    if (next !== null) await next();
  }

  // Every piece of work, the unlock and the wizard included, ends with what waited for it.
  const work: WorkRunner = { running: runner.running, cancel: runner.cancel, run: runWork };

  /** Whether new work may start now; says why not in the conversation. */
  const canStart = (needsEngagement: boolean): boolean => {
    if (runner.running()) notice(BUSY, "warning");
    else if (needsEngagement && opened === null) notice(NEEDS_ENGAGEMENT, "warning");
    else return true;
    return false;
  };

  /** What an action or the guided setup is given for one piece of work. */
  const contextFor = (work: Work): ActionContext => ({
    store,
    deps: stagedDeps(deps, work),
    dataRoot: options.dataRoot,
    opened,
    work,
    app,
    remembered,
  });

  /** `aa setup`: the guided steps first; then the picker, or the wizard if it asked for one. */
  async function setupThenHome(setup: Omit<GuidedSetup, "offerCreate">): Promise<void> {
    let next: Next = { kind: "pick" };
    await runWork("Setup", true, async (work) => {
      const outcome = await guidedSetup(contextFor(work), { ...setup, offerCreate: true });
      if (outcome === "create") next = { kind: "new" };
    });
    if (!store.get().closed) await home(next);
  }

  const controller: ShellController = {
    submit(text) {
      const current = opened;
      if (!canStart(true) || current === null) return;
      void runWork("Answering from the evidence", false, async (work) => {
        work.stage("Searching the evidence");
        await chat(store, current, stagedDeps(deps, work), text);
      });
    },
    invoke(actionId, values: FieldValues) {
      const action = options.actions.find((candidate) => candidate.id === actionId);
      if (action === undefined) return notice(`There is no action ${actionId}.`, "error");
      if (!canStart(action.engagement !== false)) return;
      void runWork(action.title, action.cancellable === true, (work) =>
        action.run(contextFor(work), values),
      );
    },
    answer: (dialogId, answer) => store.answer(dialogId, answer),
    cancel: () => runner.cancel(),
    activity() {
      idle?.touch();
      if (idle !== null && now() - lastLockRefresh >= LOCK_REFRESH_MS) refreshLock();
    },
    quit,
    closeView() {
      store.set({ view: { kind: "main" } });
      const done = viewDone;
      viewDone = null;
      done?.();
    },
  };

  return {
    controller,
    start() {
      showNoEngagement();
      if (options.setup !== undefined) return void setupThenHome(options.setup);
      const first: Next =
        options.engagement === undefined
          ? { kind: "pick" }
          : { kind: "open", id: options.engagement, method: "any" };
      void home(first);
    },
  };
}

import type { FieldValues, ShellController, ShellStore, ShellView } from "@aa/ui";
import { partialNotice } from "#src/connectors/partial.ts";
import { actionsWithChoices } from "#src/controls/releases.ts";
import { closeEngagement, type OpenEngagement } from "#src/engagement/session.ts";
import type { CommandDeps } from "#src/program.ts";
import type { AppControls, TuiAction, Work } from "#src/tui/action.ts";
import { chat } from "#src/tui/chat.ts";
import { appDeps, stagedDeps } from "#src/tui/deps.ts";
import { headerOf } from "#src/tui/header.ts";
import { createInto, destroyFlow, unlockInto } from "#src/tui/lifecycle.ts";
import { afterFailedUnlock, type Next, pickEngagement, unlockMenu } from "#src/tui/picker.ts";
import { createSession } from "#src/tui/session.ts";
import { type GuidedSetup, guidedSetup } from "#src/tui/setup-flow.ts";
import { checksAtStart } from "#src/update/check.ts";
import type { ReadyUpdate } from "#src/update/download.ts";
import { checkUpdates } from "#src/update/flow.ts";
import { updateNotice } from "#src/update/render.ts";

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
  /** The verified update whose installer runs once the app has closed, if one was accepted. */
  pendingUpdate(): ReadyUpdate | null;
}

export const PLACEHOLDER = "Ask about the evidence, or type / for commands";

/**
 * The interactive app (P12): one engagement held open for the whole session, as `aa review`
 * already does, behind the idle lock (P6-T4). The assessor asks questions in the input box and
 * runs every command from the palette, a slash command or a shortcut; each runs the CLI's own
 * code, so what is audited, checked and refused is exactly what the command does. The model never
 * writes or decides: it only proposes and answers, as everywhere else (P1).
 */
export function createTuiApp(store: ShellStore, base: CommandDeps, options: TuiOptions): TuiApp {
  let viewDone: (() => void) | null = null;
  let pending: ReadyUpdate | null = null;
  /** The opt-in check at start: its notice, shown again when an unlock clears the screen. */
  let newer: string | null = null;
  const closing = new AbortController();

  const notice = (text: string, tone: "warning" | "error" | "info" = "info") =>
    void store.append({ kind: "notice", text, tone });

  const showView = (view: ShellView) =>
    new Promise<void>((resolve) => {
      viewDone = resolve;
      store.set({ view });
    });
  const deps = appDeps(base, store, showView);

  const showNoEngagement = () => {
    store.set({
      header: headerOf(null, null),
      actions: actionsWithChoices(options.actions, base, null).filter(
        (action) => action.engagement === false,
      ),
      placeholder: null,
      lockAt: null,
      view: { kind: "main" },
    });
  };

  const session = createSession({
    store,
    deps,
    dataRoot: options.dataRoot,
    idleMinutes: options.idleMinutes,
    timer: base.timer,
    now: () => base.clock.now().epochMilliseconds,
    hooks: {
      afterLock(reason, closed) {
        store.clear();
        showNoEngagement();
        if (!closed.ok) notice(`${closed.error.message} (${closed.error.code})`, "error");
        if (reason === "idle") {
          notice(`Locked after ${session.idleMinutes()} minutes without a key.`, "warning");
        }
      },
      onIdle: () => void lockThen("idle"),
      onLockAt: (lockAt) => store.set({ lockAt }),
    },
  });
  const work = session.runner;

  function enterWorkspace(engagement: OpenEngagement, engagementName: string): void {
    store.clear();
    store.set({
      header: headerOf(engagement, engagementName),
      actions: actionsWithChoices(options.actions, base, engagement),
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
    const partial = partialNotice(engagement.log);
    if (partial !== null) notice(partial, "warning");
    if (newer !== null) notice(newer);
    session.enter(engagement, engagementName);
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
    const id = await session.lockNow(reason);
    if (id === null) return;
    const why =
      reason === "idle"
        ? "It locked itself while you were away; the keys are out of memory."
        : "Locked: the keys are out of memory.";
    await home(await unlockMenu(store, id, why));
  }

  async function switchNow(): Promise<void> {
    await session.lockNow("manual");
    await home({ kind: "pick" });
  }

  async function destroyNow(): Promise<void> {
    const id = await session.lockNow("manual");
    if (id === null) return;
    const destroyed = await destroyFlow(store, work, options.dataRoot, id, deps);
    await home(destroyed ? { kind: "pick" } : await unlockMenu(store, id, "Not destroyed."));
  }

  /** Asks GitHub once, only when `AA_UPDATE_CHECK=1`; a failure is not worth a word at start. */
  async function checkAtStart(): Promise<void> {
    if (!checksAtStart(deps.env)) return;
    const checked = await checkUpdates(deps.updates, closing.signal);
    if (!checked.ok || checked.value.status !== "available" || store.get().closed) return;
    newer = updateNotice(checked.value);
    notice(newer);
  }

  async function quitNow(): Promise<void> {
    closing.abort();
    store.cancelDialogs();
    work.cancel();
    await session.lockNow("exit");
    store.set({ closed: true });
  }

  const app: AppControls = {
    refreshHeader: () => {
      const opened = session.opened();
      if (opened !== null) store.set({ header: headerOf(opened, session.name()) });
    },
    lock: (reason = "manual") => session.later(() => lockThen(reason)),
    switchEngagement: () => session.later(switchNow),
    destroyEngagement: () => session.later(destroyNow),
    idleLocksReview: false,
    showView,
    installUpdate(ready) {
      pending = ready;
      quit();
    },
    quit,
  };

  // Esc's stop first, so Ctrl-D does not wait for an ingest to finish.
  function quit(): void {
    work.cancel();
    session.later(quitNow);
  }

  /** Whether new work may start now; says why not in the conversation. */
  const canStart = (needsEngagement: boolean): boolean => {
    const refusal = session.refusal(needsEngagement);
    if (refusal !== null) notice(refusal, "warning");
    return refusal === null;
  };

  const contextFor = (work: Work) => session.contextFor(work, app);

  /** `aa setup`: the guided steps first; then the picker, or the wizard if it asked for one. */
  async function setupThenHome(setup: Omit<GuidedSetup, "offerCreate">): Promise<void> {
    let next: Next = { kind: "pick" };
    await work.run("Setup", true, async (running) => {
      const outcome = await guidedSetup(contextFor(running), { ...setup, offerCreate: true });
      if (outcome === "create") next = { kind: "new" };
    });
    if (!store.get().closed) await home(next);
  }

  const controller: ShellController = {
    submit(text) {
      const current = session.opened();
      if (!canStart(true) || current === null) return;
      void work.run("Answering from the evidence", false, async (running) => {
        running.stage("Searching the evidence");
        await chat(store, current, stagedDeps(deps, running), text);
      });
    },
    invoke(actionId, values: FieldValues) {
      const action = options.actions.find((candidate) => candidate.id === actionId);
      if (action === undefined) return notice(`There is no action ${actionId}.`, "error");
      if (!canStart(action.engagement !== false)) return;
      void work.run(action.title, action.cancellable === true, (running) =>
        action.run(contextFor(running), values),
      );
    },
    answer: (dialogId, answer) => store.answer(dialogId, answer),
    cancel: () => work.cancel(),
    activity: () => session.touch(),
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
      void checkAtStart();
      if (options.setup !== undefined) return void setupThenHome(options.setup);
      const first: Next =
        options.engagement === undefined
          ? { kind: "pick" }
          : { kind: "open", id: options.engagement, method: "any" };
      void home(first);
    },
    pendingUpdate: () => pending,
  };
}

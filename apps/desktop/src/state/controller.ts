import {
  type FieldValues,
  type GuiActionSpec,
  type GuiEngagementEntry,
  type GuiEventOf,
  type GuiPromptAnswer,
  type GuiTone,
  jobOf,
  type PlainDate,
  type UpdateReport,
  UpdateReport as UpdateReportSchema,
} from "@aa/core";
import { EngineClient, eventOf, type Reply, type Request, resultData } from "#src/engine/client.ts";
import type { EngineStatus, MenuId, Started, Transport } from "#src/engine/transport.ts";
import type { SetupChoice } from "#src/screens/setup/setup-view.ts";
import {
  type AppState,
  applyEvent,
  initialState,
  type LogEntry,
  stopping,
} from "#src/state/app-state.ts";
import {
  loadSettings,
  type Settings,
  type SettingsStorage,
  saveSettings,
} from "#src/state/settings.ts";
import { createStore, type Store } from "#src/state/store.ts";

/** The app's screens, in the order of the left navigation (P14-T3). */
export const SCREENS = [
  "home",
  "evidence",
  "ask",
  "analysis",
  "review",
  "rfis",
  "memory",
  "outputs",
  "models",
  "settings",
  "system",
] as const;
export type Screen = (typeof SCREENS)[number] | "setup";

/** What the last runs of a background action came to: `runs` of the `asked` that were wanted. */
export interface Finished {
  readonly asked: number;
  readonly runs: readonly Ran[];
}

/** Whether an action with these values runs in the background, so may end on another screen. */
const inBackground = (action: GuiActionSpec, fields: FieldValues): boolean =>
  jobOf({ request: "runAction", actionId: action.id, fields }, [action])?.lane === "background";

/** What the window shows besides the engine's state: the screen, and a dialog the app opened. */
export interface UiState {
  readonly screen: Screen;
  /** A dialog of the app's own (not a sidecar prompt). */
  readonly dialog:
    | { readonly kind: "about" }
    | { readonly kind: "help" }
    | { readonly kind: "walkthrough" }
    | { readonly kind: "glossary"; readonly term?: string }
    | { readonly kind: "engineStopped" }
    | { readonly kind: "closeWhileWorking" }
    | { readonly kind: "updated"; readonly version: string }
    | { readonly kind: "destroy"; readonly engagementId: string }
    | null;
  readonly engagements: readonly GuiEngagementEntry[];
  /** An engagement to open first, from the launch arguments. */
  readonly launchEngagement: string | null;
  /** The command palette is open (Ctrl-K or Cmd-K). */
  readonly palette: boolean;
  /** The last action run from the palette, shown until dismissed. */
  readonly ran: Ran | null;
  /**
   * What each background action last came to, by its id, so that it is there when the assessor
   * comes back to its screen (#302). In memory only, and gone on lock.
   */
  readonly finished: Readonly<Record<string, Finished | undefined>>;
  /** Setup runs on its own screen: its questions are drawn there, not as dialogs (#260). */
  readonly inlineSetup: boolean;
  /** The provider setup found, for the new engagement wizard to start from (#260). */
  readonly wizardStart: SetupChoice | null;
  /** What the last check for updates found (decision 0014). */
  readonly update: UpdateReport | null;
  /** Home's update banner was put away for this session. */
  readonly updateHidden: boolean;
}

/** What one action run caused: the reply, and the blocks of output it added. */
export interface Ran {
  readonly title: string;
  readonly fields: FieldValues;
  readonly reply: Reply;
  readonly output: readonly LogEntry[];
  /** It ended on an error; one it did not expect is a line of the output, not of the reply. */
  readonly failed: boolean;
  /** The assessor pressed Stop on it. */
  readonly stopped: boolean;
}

/** How often input in the window resets the idle lock's wait, at most. */
const ACTIVITY_MS = 5_000;

/**
 * The app: the engine client, the engine's state, the window's own state and the settings. One
 * instance for the window, made in main.tsx; tests make their own with a fake transport.
 */
export class AppController {
  /** The requests Stop was pressed on, until each ends. */
  readonly #stopped = new Set<number>();
  readonly client: EngineClient;
  readonly state: Store<AppState>;
  readonly ui: Store<UiState>;
  readonly settings: Store<Settings>;
  readonly #transport: Transport;
  readonly #storage: SettingsStorage;
  readonly #now: () => number;
  #lastActivity = 0;

  constructor(transport: Transport, storage: SettingsStorage, now: () => number = Date.now) {
    this.#transport = transport;
    this.#storage = storage;
    this.#now = now;
    this.client = new EngineClient(transport);
    this.state = createStore<AppState>(initialState);
    this.settings = createStore(loadSettings(storage));
    this.ui = createStore<UiState>({
      screen: this.settings.get().setupDone ? "home" : "setup",
      dialog: null,
      engagements: [],
      launchEngagement: null,
      palette: false,
      ran: null,
      finished: {},
      inlineSetup: false,
      wizardStart: null,
      update: null,
      updateHidden: false,
    });
    this.client.subscribe((event) => {
      this.state.set((state) => applyEvent(state, event, this.#now()));
      if (event.event === "locked") this.#afterLock(event);
      if (event.event === "update") this.#updateFound(event.report);
      if (event.event === "result" && event.actionId === "update") {
        const report = UpdateReportSchema.safeParse(event.data);
        if (report.success) this.#updateFound(report.data);
      }
    });
    transport.onStatus((status) => this.#onStatus(status));
    transport.onMenu((id) => this.menu(id));
    transport.onCloseRequested(() => this.closeRequested());
  }

  /** Starts the engine, then lists what the home screen needs. */
  async boot(): Promise<void> {
    let started: Started;
    try {
      started = await this.#transport.start(this.settings.get().dataDir || undefined);
    } catch (status) {
      this.#onStatus(status as EngineStatus);
      return;
    }
    this.state.set((state) => ({
      ...state,
      engine: {
        state: "running",
        restarted: false,
        appVersion: started.appVersion,
        sidecarVersion: started.sidecarVersion,
      },
    }));
    this.ui.set((ui) => ({ ...ui, launchEngagement: started.launch.engagement ?? null }));
    await this.request({ request: "setIdleMinutes", minutes: this.settings.get().idleMinutes });
    await this.request({ request: "listActions" });
    await this.refreshEngagements();
    // Not awaited, and a failure is not worth a word at start: the assessor did not ask just now.
    if (this.settings.get().checkUpdates) void this.checkUpdates();
  }

  /** Asks GitHub for newer releases; what it found goes to the Updates panel and Home. */
  checkUpdates(): Promise<Reply> {
    return this.request({ request: "update.check" });
  }

  request(request: Request): Promise<Reply> {
    return this.client.request(request, jobOf(request, this.state.get().actions));
  }

  async refreshEngagements(): Promise<void> {
    const reply = await this.request({ request: "listEngagements" });
    const listed = eventOf(reply, "engagements");
    if (listed !== undefined) this.ui.set((ui) => ({ ...ui, engagements: listed.items }));
  }

  go(screen: Screen): void {
    this.ui.set((ui) => ({ ...ui, screen }));
  }

  openDialog(dialog: UiState["dialog"]): void {
    this.ui.set((ui) => ({ ...ui, dialog }));
  }

  /**
   * Runs one action of the registry (`runAction`), as its `aa` command runs: resolves with the
   * reply and the blocks of output it added, for the screen to show.
   */
  async run(actionId: string, fields: FieldValues, title = actionId): Promise<Ran> {
    const reply = await this.request({ request: "runAction", actionId, fields });
    const output = this.state
      .get()
      .log.filter((entry) => entry.from !== undefined && entry.from === reply.id);
    return {
      title,
      fields,
      reply,
      output,
      failed: reply.errors.length > 0 || eventOf(reply, "workEnded")?.failed === true,
      stopped: reply.id !== undefined && this.#stopped.delete(reply.id),
    };
  }

  /**
   * Runs an action for its panel or the palette. Returns the run for the caller to show, or null
   * when it is not the caller's to show: `runEach` kept it for its screen, or dropped it.
   */
  async runShown(action: GuiActionSpec, fields: FieldValues): Promise<Ran | null> {
    const runs = await this.runEach(action, [fields]);
    return inBackground(action, fields) ? null : (runs?.at(-1) ?? null);
  }

  /**
   * Runs an action once for each of `each`, in turn, until one fails or is stopped. Background
   * work is kept for its screen as it goes, and a notice says how it ended, since the assessor may
   * be elsewhere by then. Null when its engagement is no longer the one open: nothing of it may
   * show. Work that runs alone is never cut short by a lock, so one after it is its own doing, as
   * an update's or a destroy's.
   */
  async runEach(
    action: GuiActionSpec,
    each: readonly FieldValues[],
    titleOf: (fields: FieldValues) => string = () => action.title,
  ): Promise<readonly Ran[] | null> {
    const engagement = this.state.get().engagement?.id;
    const keep = (kept: Finished | undefined) =>
      this.ui.set((ui) => ({ ...ui, finished: { ...ui.finished, [action.id]: kept } }));
    keep(undefined);
    const runs: Ran[] = [];
    for (const fields of each) {
      const ran = await this.run(action.id, fields, titleOf(fields));
      const alone = (action.lane ?? "alone") === "alone";
      if (!alone && this.state.get().engagement?.id !== engagement) return null;
      runs.push(ran);
      const ended = ran.failed || ran.stopped || runs.length === each.length;
      if (inBackground(action, fields)) {
        keep({ asked: each.length, runs: [...runs] });
        if (ended) this.#tellEnded(action, ran);
      }
      if (ended) break;
    }
    return runs;
  }

  #tellEnded({ title, group }: GuiActionSpec, ran: Ran): void {
    if (ran.failed) this.notify(`"${title}" has failed. The reason is under ${group}.`, "error");
    else if (ran.stopped)
      this.notify(`"${title}" has stopped. What it did is under ${group}.`, "info");
    else this.notify(`"${title}" has finished. The result is under ${group}.`, "success");
  }

  /** A notice of the app's own. */
  notify(text: string, tone: GuiTone): void {
    this.state.set((state) => applyEvent(state, { event: "notice", text, tone }, this.#now()));
  }

  /**
   * Asks a question as `aa ask` does (FR-21): the turn shows at once, and the answer only once
   * every quote is checked. The conversation is kept in memory only and cleared on lock.
   */
  async ask(question: string, asOf?: PlainDate): Promise<void> {
    const id = (this.state.get().conversation.at(-1)?.id ?? 0) + 1;
    const turn = { id, question, errors: [], pending: true };
    this.state.set((state) => ({ ...state, conversation: [...state.conversation, turn] }));
    const reply = await this.request({
      request: "ask",
      question,
      ...(asOf === undefined ? {} : { asOf }),
    });
    const report = resultData(reply, "ask");
    this.state.set((state) => ({
      ...state,
      conversation: state.conversation.map((t) =>
        t.id === id ? { ...t, report, errors: reply.errors, pending: false } : t,
      ),
    }));
  }

  /** Clear conversation: nothing of it is kept, the engine's follow-up turns included. */
  clearConversation(): void {
    this.state.set((state) => ({ ...state, conversation: [] }));
    void this.request({ request: "clearConversation" });
  }

  /** Drops blocks of output by title, such as `aa init`'s text with the recovery code once shown. */
  forgetOutput(title: string): void {
    this.state.set((state) => ({
      ...state,
      log: state.log.filter((entry) => entry.title !== title),
    }));
  }

  /** Takes one notice off the screen. */
  dismiss(id: number): void {
    this.state.set((state) => ({ ...state, log: state.log.filter((entry) => entry.id !== id) }));
  }

  answer(promptId: number, answer: GuiPromptAnswer): Promise<Reply> {
    return this.request({ request: "answerPrompt", promptId, answer });
  }

  /** Stop: the job of request `id` ends after the step in hand; the others go on. */
  stop(id: number): void {
    this.#stopped.add(id);
    this.state.set((state) => stopping(state, id));
    void this.request({ request: "cancel", job: id });
  }

  /** Input in the window: the idle lock's wait starts again (at most every few seconds). */
  activity(): void {
    const now = this.#now();
    if (this.state.get().engagement === null || now - this.#lastActivity < ACTIVITY_MS) return;
    this.#lastActivity = now;
    void this.request({ request: "activity" });
  }

  updateSettings(change: Partial<Settings>): void {
    const next = { ...this.settings.get(), ...change };
    saveSettings(this.#storage, next);
    this.settings.set(next);
    if (change.idleMinutes !== undefined) {
      void this.request({ request: "setIdleMinutes", minutes: change.idleMinutes });
    }
  }

  /** Changes the data folder: the engagement locks, and the engine starts again on the new one. */
  async changeDataDir(dataDir: string): Promise<void> {
    this.updateSettings({ dataDir });
    await this.#transport.stop(false);
    this.client.abandon();
    this.state.set((state) => ({ ...initialState, actions: state.actions }));
    this.#forgetRuns();
    await this.boot();
  }

  /** A native menu item. */
  menu(id: MenuId): void {
    if (id === "about") this.openDialog({ kind: "about" });
    else if (id === "help") this.openDialog({ kind: "help" });
    else if (id === "lock") void this.request({ request: "lock" });
    else if (id === "switch") void this.request({ request: "lock", switching: true });
    else this.quit();
  }

  /** The close button: with work running, ask; otherwise lock and quit. */
  closeRequested(): void {
    if (this.state.get().jobs.length > 0) this.openDialog({ kind: "closeWhileWorking" });
    else this.quit();
  }

  /** Quit: the engine locks the engagement first (reason exit), then the app closes. */
  quit(): void {
    void this.#transport.stop(true);
  }

  /** After the engine restarts or a dialog asks for it. */
  async restartEngine(): Promise<void> {
    this.openDialog(null);
    await this.boot();
  }

  /**
   * A check's report, or how an update ended: on Windows the installer waits for the app to close,
   * so it closes itself; elsewhere the new version starts with the next launch.
   */
  #updateFound(report: UpdateReport): void {
    this.ui.set((ui) => ({ ...ui, update: report }));
    if (report.outcome === "started") this.quit();
    if (report.outcome === "installed" && report.latest !== null) {
      this.openDialog({ kind: "updated", version: report.latest });
    }
  }

  #afterLock(event: GuiEventOf<"locked">): void {
    this.#forgetRuns();
    if (event.reason === "destroy") return;
    this.ui.set((ui) => ({ ...ui, screen: ui.screen === "setup" ? "setup" : "home" }));
    void this.refreshEngagements();
  }

  /** What a run found belongs to the engagement it ran on: gone however that locks. */
  #forgetRuns(): void {
    this.ui.set((ui) => ({ ...ui, ran: null, finished: {} }));
  }

  #onStatus(status: EngineStatus): void {
    this.client.abandon();
    this.#forgetRuns();
    const locked = (state: AppState): AppState => ({
      ...applyEvent(state, { event: "locked", reason: "exit" }, this.#now()),
      jobs: [],
    });
    if (status.state === "running") {
      // It died once and was started again: the engagement it held is locked.
      this.state.set((state) => ({
        ...locked(state),
        engine: { ...state.engine, state: "running", restarted: true },
      }));
      this.go("home");
      void this.refreshEngagements();
      return;
    }
    const detail =
      status.state === "mismatch"
        ? `app ${status.app}, engine ${status.sidecar || "unknown"}`
        : undefined;
    this.state.set((state) => ({
      ...locked(state),
      engine: { ...state.engine, state: status.state, detail },
    }));
    if (status.state === "stopped") this.openDialog({ kind: "engineStopped" });
  }
}

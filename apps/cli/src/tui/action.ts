import type { AaError, IsmVersion, JobLane, Result } from "@aa/core";
import type { ActionSpec, FieldValues, ShellStore, ShellView } from "@aa/ui";
import type { OpenEngagement } from "#src/engagement/session.ts";
import type { CommandDeps } from "#src/program.ts";
import type { ReadyUpdate } from "#src/update/download.ts";
import type { UpdateOutcome } from "#src/update/flow.ts";

/** The work in hand, as an action reports it: its stages, its progress and its stop signal. */
export interface Work {
  /** Set by Esc when the action is cancellable. */
  readonly signal: AbortSignal;
  /** Ends the stage in hand (done) and starts `label`. */
  stage(label: string): void;
  readonly progress: (done: number, total: number) => void;
}

/**
 * What the app does for an action beyond its own work. Lock, switch, destroy and quit happen once
 * the action has ended, so the work in hand is never cut off by its own request.
 */
export interface AppControls {
  /** Redraws the header: the models or the engagement changed. */
  refreshHeader(): void;
  /** Locks the engagement (audited) and shows its unlock screen; `idle` when the idle lock fired. */
  lock(reason?: "manual" | "idle"): void;
  /** Locks the engagement and shows the engagement picker. */
  switchEngagement(): void;
  /** Locks the engagement, then erases it for good once its id is typed and it is unlocked again. */
  destroyEngagement(): void;
  /** Shows the review screen in place of the conversation until the assessor closes it. */
  showView(view: ShellView): Promise<void>;
  /**
   * Locks the engagement, then runs a verified update's installer: the terminal app closes first
   * and leaves it the terminal; the desktop app waits for it and hears how it `ended`.
   */
  installUpdate(ready: ReadyUpdate, ended: (result: Result<UpdateOutcome>) => void): void;
  /** True when the front end's own idle lock covers the review screen, so the review needs none. */
  readonly idleLocksReview: boolean;
  /** Locks the engagement (reason exit) and closes the app. */
  quit(): void;
}

/**
 * Where a command's result goes as data, besides its text in the conversation: the desktop
 * sidecar (P14-T2) sends it to the app as the object `--json` prints. The terminal app has none.
 */
export type ResultSink = (title: string, value: unknown) => void;

/** Where a command's refusal or failure goes as data, besides its text: the desktop sidecar's. */
export type FailureSink = (title: string, error: AaError) => void;

/** Where `report` shows a result: the conversation, and the sinks when there are any. */
export interface ReportTarget {
  readonly store: ShellStore;
  readonly results?: ResultSink | undefined;
  readonly failures?: FailureSink | undefined;
}

/** What an action is given when it runs. */
export interface ActionContext extends ReportTarget {
  readonly store: ShellStore;
  /** The command dependencies, with the app's prompter and warnings shown as notices. */
  readonly deps: CommandDeps;
  readonly dataRoot: string;
  /** The engagement held open; null only for actions with `engagement: false`. */
  readonly opened: OpenEngagement | null;
  readonly work: Work;
  readonly app: AppControls;
  /** Answers kept for this session only (the assessor's name), never written anywhere. */
  readonly remembered: Map<string, string>;
}

/** The key of the assessor's name in `remembered`. */
export const ASSESSOR_KEY = "assessor";

/** What a form's choices may depend on: the build and the engagement open (#304). */
export interface FieldFacts {
  /** The ISM releases this build bundles, oldest first; empty when it bundles none. */
  readonly releases: readonly IsmVersion[];
  /** The open engagement's pinned release; undefined with none open. */
  readonly pinned?: IsmVersion | undefined;
}

/** One thing the app can do: its palette entry and form, and how it runs. */
export interface TuiAction extends ActionSpec {
  /** False when the action needs no engagement open (doctor, controls list); true by default. */
  readonly engagement?: boolean;
  /** True when Esc stops it (ingest, map, gaps, an index rebuild). */
  readonly cancellable?: boolean;
  /** What may run beside it in the desktop app (#302); `alone` when not said. */
  readonly lane?: JobLane | ((values: FieldValues) => JobLane);
  /** Actions that share a turn never run together; its own id by default. */
  readonly turn?: string;
  /** The form's fields with their choices filled in; without it, `fields` as they stand. */
  fieldsFor?(facts: FieldFacts): ActionSpec["fields"];
  /** Runs to its end; results and errors go into the conversation. */
  run(context: ActionContext, values: FieldValues): Promise<void>;
}

/** A field's text, trimmed; "" when empty or not a text field. */
export const textOf = (values: FieldValues, name: string): string => {
  const value = values[name];
  return typeof value === "string" ? value.trim() : "";
};

/** A field's text, or undefined when empty, for an optional option. */
export const optionalText = (values: FieldValues, name: string): string | undefined => {
  const value = textOf(values, name);
  return value === "" ? undefined : value;
};

export const flagOf = (values: FieldValues, name: string): boolean => values[name] === true;

/** An error as the CLI prints it on stderr: its fixed message and code, never its cause. */
export const errorText = (error: AaError): string => `${error.message} (${error.code})`;

/**
 * Shows a command's result in the conversation: the text the CLI prints (its renderer already
 * makes client text terminal-safe), or the error as the CLI prints it; the value itself goes to
 * the result sink, if any. Returns whether it was ok.
 */
export function report<T>(
  target: ReportTarget,
  title: string,
  result: Result<T>,
  render: (value: T) => string,
): boolean {
  if (result.ok) {
    target.results?.(title, result.value);
    const text = render(result.value).trimEnd();
    target.store.append({ kind: "output", title, text, tone: "plain" });
  } else {
    showError(target, title, result.error);
  }
  return result.ok;
}

/** An error in the conversation, as the CLI prints it; the error itself to the failure sink. */
export function showError(target: ReportTarget, title: string, error: AaError): void {
  target.failures?.(title, error);
  target.store.append({ kind: "output", title, text: errorText(error), tone: "error" });
}

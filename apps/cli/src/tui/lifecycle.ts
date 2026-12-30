import { aaError, err, ok, type Result } from "@aa/core";
import type { ShellStore } from "@aa/ui";
import { confirmDestroy } from "#src/commands/destroy.ts";
import { createEngagement } from "#src/engagement/create.ts";
import { type DestroyOptions, destroyEngagement } from "#src/engagement/destroy.ts";
import { renderDestroyText, renderInitText } from "#src/engagement/render.ts";
import { type OpenEngagement, openEngagement, type UnlockWith } from "#src/engagement/session.ts";
import { askInitAnswers, type InitOptions } from "#src/engagement/wizard.ts";
import type { CommandDeps } from "#src/program.ts";
import { errorText, type ReportTarget, report } from "#src/tui/action.ts";
import { engagementName } from "#src/tui/header.ts";
import type { Next } from "#src/tui/picker.ts";
import type { WorkRunner } from "#src/tui/work.ts";

/** An engagement unlocked by the app, with the name its encrypted row holds. */
export interface Unlocked {
  readonly opened: OpenEngagement;
  readonly name: string;
}

/**
 * What a front end does within the unlock's own work, so that a lock or a quit asked for
 * meanwhile, which waits for work to end, finds the engagement held and closes it.
 */
export interface UnlockSteps {
  /** Before the keys are unlocked, such as locking the engagement open now. */
  before(): Promise<void>;
  /** Holds what was unlocked. */
  hold(unlocked: Unlocked): void;
}

const UNLOCK_STOPPED = aaError("INTERNAL_UNEXPECTED", "The unlock stopped on an unexpected error");

/**
 * Unlocks an engagement as `aa unlock` does (the keychain, else the passphrase, or the recovery
 * code), with the passphrase asked in a dialog. The session then stays open until the lock.
 */
export async function unlockInto(
  runner: WorkRunner,
  dataRoot: string,
  id: string,
  method: UnlockWith,
  deps: CommandDeps,
  steps?: UnlockSteps,
): Promise<Result<Unlocked>> {
  let result: Result<Unlocked> | null = null;
  await runner.run(`Unlocking ${id}`, false, async (work) => {
    await steps?.before();
    work.stage(method === "recovery" ? "Unlocking with the recovery code" : "Unlocking the keys");
    const opened = await openEngagement(dataRoot, id, method, deps);
    if (!opened.ok) {
      result = opened;
      return;
    }
    work.stage("Checking the audit log and the engagement record");
    const name = await engagementName(opened.value);
    const unlocked = { opened: opened.value, name: name.ok ? name.value : id };
    result = ok(unlocked);
    steps?.hold(unlocked);
  });
  return result ?? err(UNLOCK_STOPPED);
}

/**
 * `aa init` with `options` (the wizard asks the rest through the prompter), then the engagement
 * made and reported, with the recovery code shown only now. Its id, or null.
 */
export async function createWith(
  target: ReportTarget,
  runner: WorkRunner,
  dataRoot: string,
  options: InitOptions,
  deps: CommandDeps,
): Promise<string | null> {
  const answers = await askInitAnswers(options, deps);
  if (!answers.ok) {
    target.failures?.("New engagement", answers.error);
    target.store.append({ kind: "notice", text: errorText(answers.error), tone: "warning" });
    return null;
  }
  let created: string | null = null;
  await runner.run("Creating the engagement", false, async (work) => {
    work.stage("Making the keys, the audit log and its first seal");
    const result = await createEngagement(dataRoot, answers.value, deps);
    if (report(target, "New engagement", result, renderInitText) && result.ok) {
      created = result.value.engagementId;
    }
  });
  return created;
}

const OPEN_NOW = "open";
const BACK = "back";

/**
 * The `aa init` wizard in dialogs, then the engagement made. Its report, with the recovery code
 * shown only now, stays on screen until the assessor moves on.
 */
export async function createInto(
  store: ShellStore,
  runner: WorkRunner,
  dataRoot: string,
  deps: CommandDeps,
): Promise<Next> {
  const created = await createWith({ store }, runner, dataRoot, { recovery: true }, deps);
  if (created === null) return { kind: "pick" };
  const moveOn = await store.ask({
    kind: "select",
    title: "The engagement is ready",
    message:
      "Write down the recovery code above first: it is not shown again. Then open the engagement, add evidence with /ingest, and ask questions about it in the input box.",
    choices: [
      { value: OPEN_NOW, label: "Open it now" },
      { value: BACK, label: "Back to the engagements" },
    ],
  });
  return moveOn.ok && moveOn.value === OPEN_NOW
    ? { kind: "open", id: created, method: "any" }
    : { kind: "pick" };
}

/**
 * `aa destroy` on an engagement the app has just locked: its id typed back, then the passphrase
 * (the keychain alone is not enough), then the signed record kept and the keys and files erased.
 * Returns whether it was destroyed.
 */
export async function destroyFlow(
  store: ShellStore,
  runner: WorkRunner,
  dataRoot: string,
  id: string,
  deps: CommandDeps,
): Promise<boolean> {
  const confirmed = await confirmDestroy(id, false, deps.prompter);
  if (!confirmed.ok) {
    store.append({ kind: "notice", text: errorText(confirmed.error), tone: "warning" });
    return false;
  }
  const how = { recovery: false, publicKey: undefined };
  return destroyWith({ store }, runner, dataRoot, id, how, deps);
}

/**
 * `aa destroy` once confirmed: the passphrase or recovery code (asked through the prompter; the
 * keychain alone is not enough), the signed record kept, the keys and files erased. Returns
 * whether it was destroyed.
 */
export async function destroyWith(
  target: ReportTarget,
  runner: WorkRunner,
  dataRoot: string,
  id: string,
  how: DestroyOptions,
  deps: CommandDeps,
): Promise<boolean> {
  let destroyed = false;
  await runner.run(`Destroying ${id}`, false, async (work) => {
    work.stage("Signing the destruction record, then erasing the keys and files");
    const result = await destroyEngagement(dataRoot, id, how, deps);
    destroyed = report(target, "Destroyed", result, renderDestroyText);
  });
  return destroyed;
}

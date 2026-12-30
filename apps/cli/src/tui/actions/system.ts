import { ok } from "@aa/core";
import { type FieldValues, KEYMAP } from "@aa/ui";
import { diagnose } from "#src/commands/doctor.ts";
import { prepareSupportReport } from "#src/commands/support.ts";
import { renderDoctorText } from "#src/doctor/render.ts";
import { doctorDepsOf } from "#src/doctor/run.ts";
import { IDLE_VARIABLE, idleMinutes } from "#src/engagement/idle.ts";
import { renderSupportMarkdown } from "#src/support/issue-report.ts";
import {
  type ActionContext,
  ASSESSOR_KEY,
  flagOf,
  report,
  showError,
  type TuiAction,
} from "#src/tui/action.ts";
import { rulesSet, rulesShow, scopeSet, scopeShow } from "#src/tui/actions/controls.ts";
import { chooseModel } from "#src/tui/actions/models.ts";
import { opened } from "#src/tui/actions/opened.ts";
import { forgetTurns } from "#src/tui/chat.ts";

const GROUP = "App";

/** Runs another action from a menu: its form first when it has fields; Esc on the form skips it. */
async function runFrom(context: ActionContext, action: TuiAction): Promise<void> {
  if (action.fields.length === 0) return action.run(context, {});
  const filled = await context.store.ask({
    kind: "form",
    title: action.title,
    fields: action.fields,
  });
  if (filled.ok && typeof filled.value === "object") await action.run(context, filled.value);
}

/** Shows how the idle lock is set; it is read once, when the app starts. */
function showIdleLock(context: ActionContext): void {
  const minutes = idleMinutes(context.deps.env);
  if (!minutes.ok) {
    showError(context, "Idle lock", minutes.error);
    return;
  }
  context.store.append({
    kind: "notice",
    tone: "info",
    text: `The engagement locks after ${minutes.value} minutes without a key. Set ${IDLE_VARIABLE} before starting the app to change it.`,
  });
}

/** Changes the name recorded with each review decision, kept for this session only. */
async function changeName(context: ActionContext): Promise<void> {
  const known = context.remembered.get(ASSESSOR_KEY);
  const typed = await context.store.ask({
    kind: "text",
    title: "Your name, recorded with each decision (this session only)",
    ...(known !== undefined && { initial: known }),
    validate: (value) => (value.trim() === "" ? "Type your name" : undefined),
  });
  if (typed.ok && typeof typed.value === "string") {
    context.remembered.set(ASSESSOR_KEY, typed.value.trim());
  }
}

interface Setting {
  readonly value: string;
  readonly label: string;
  readonly hint?: string;
  run(context: ActionContext): Promise<void>;
}

const SETTINGS: readonly [Setting, ...Setting[]] = [
  {
    value: "model",
    label: "Models",
    hint: "choose the chat or embeddings model",
    run: (c: ActionContext) => runFrom(c, chooseModel),
  },
  {
    value: "rules",
    label: "Rule settings",
    hint: "show them",
    run: (c: ActionContext) => runFrom(c, rulesShow),
  },
  {
    value: "rules-set",
    label: "Change rule settings",
    hint: "as-of date, files, unset",
    run: (c: ActionContext) => runFrom(c, rulesSet),
  },
  {
    value: "scope",
    label: "Scope",
    hint: "show controls marked out of scope",
    run: (c: ActionContext) => runFrom(c, scopeShow),
  },
  {
    value: "scope-set",
    label: "Mark controls in or out of scope",
    run: (c: ActionContext) => runFrom(c, scopeSet),
  },
  { value: "name", label: "Your name", hint: "for review decisions", run: changeName },
  {
    value: "idle",
    label: "Idle lock",
    hint: "how long until it locks",
    run: async (c: ActionContext) => showIdleLock(c),
  },
];

/** Settings (Ctrl-S): one menu for every setting; it stays open until Esc. */
const settings: TuiAction = {
  id: "settings",
  title: "Settings: models, rules, scope, your name",
  group: GROUP,
  slash: "settings",
  shortcut: "Ctrl-S",
  keywords: "config preferences configure options",
  fields: [],
  async run(context) {
    opened(context);
    let last: string = SETTINGS[0].value;
    for (;;) {
      const picked = await context.store.ask({
        kind: "select",
        title: "Settings",
        message: "Esc closes",
        choices: SETTINGS.map(({ value, label, hint }) => ({ value, label, hint })),
        initial: last,
      });
      const setting = picked.ok ? SETTINGS.find((s) => s.value === picked.value) : undefined;
      if (setting === undefined) return;
      last = setting.value;
      await setting.run(context);
    }
  },
};

const doctor: TuiAction = {
  id: "doctor",
  lane: "beside",
  title: "Check this computer: bundle, keychain, SQLite, sandbox, OCR, model endpoint",
  group: GROUP,
  slash: "doctor",
  keywords: "aa doctor health check diagnose",
  engagement: false,
  fields: [
    {
      kind: "toggle",
      name: "offline",
      label: "Skip every check that uses the network",
      hint: "the model server check is skipped",
    },
  ],
  async run(context, values: FieldValues) {
    context.work.stage("Running the checks");
    const { env } = context.deps;
    const run = { ...doctorDepsOf(context.deps), offline: flagOf(values, "offline"), env };
    const result = await diagnose(context.dataRoot, run, context.opened ?? undefined);
    report(context, "Doctor", ok(result), (value) => renderDoctorText(value, false));
  },
};

const support: TuiAction = {
  id: "support",
  lane: "beside",
  title: "Prepare an issue report (no client data; nothing is sent)",
  group: GROUP,
  slash: "support",
  keywords: "aa support bug issue report crash",
  engagement: false,
  fields: [],
  async run(context) {
    context.work.stage("Collecting versions, platform and offline checks");
    const result = await prepareSupportReport(context.dataRoot, doctorDepsOf(context.deps));
    report(context, "Issue report", ok(result), renderSupportMarkdown);
  },
};

/** The keyboard map as text, the same list the help screen (`?`) draws. */
export const keymapText = (): string =>
  KEYMAP.map((section) =>
    [section.title, ...section.keys.map(({ keys, does }) => `  ${keys.padEnd(34)} ${does}`)].join(
      "\n",
    ),
  ).join("\n\n");

const appAction = (
  id: string,
  title: string,
  slash: string,
  does: (context: ActionContext) => void,
  extra: Partial<TuiAction> = {},
): TuiAction => ({
  id,
  title,
  group: GROUP,
  slash,
  fields: [],
  ...extra,
  run: async (context) => does(context),
});

export const SYSTEM_ACTIONS: readonly TuiAction[] = [
  settings,
  doctor,
  support,
  appAction(
    "help",
    "Keys and commands",
    "help",
    (c) => c.store.append({ kind: "output", title: "Keys", text: keymapText(), tone: "plain" }),
    { engagement: false, lane: "beside", keywords: "keys keyboard shortcuts" },
  ),
  appAction(
    "clear",
    "Clear the conversation (nothing is kept)",
    "clear",
    (c) => {
      c.store.clear();
      if (c.opened !== null) forgetTurns(c.opened);
    },
    { shortcut: "Ctrl-L", engagement: false, lane: "beside" },
  ),
  appAction("lock", "Lock the engagement", "lock", (c) => c.app.lock(), { lane: "beside" }),
  appAction("switch", "Switch engagement", "switch", (c) => c.app.switchEngagement(), {
    keywords: "open other engagement picker",
    lane: "beside",
  }),
  appAction(
    "destroy",
    "Destroy this engagement for good",
    "destroy",
    (c) => c.app.destroyEngagement(),
    { keywords: "aa destroy erase delete" },
  ),
  appAction("quit", "Lock and quit", "quit", (c) => c.app.quit(), {
    shortcut: "Ctrl-D",
    engagement: false,
    keywords: "exit close",
    lane: "beside",
  }),
];

import { renderMapText } from "#src/agent/render.ts";
import { findGaps, GAP_CONTROLS } from "#src/commands/gaps.ts";
import { mapControls } from "#src/commands/map.ts";
import { idleMinutes } from "#src/engagement/idle.ts";
import { parseDate, parseLimit } from "#src/options.ts";
import { assessorName, renderReviewText, runReview } from "#src/review/run.ts";
import { parseOut } from "#src/rules/export.ts";
import { renderGapsText } from "#src/rules/render.ts";
import { today } from "#src/rules/task.ts";
import {
  type ActionContext,
  ASSESSOR_KEY,
  flagOf,
  report,
  showError,
  type TuiAction,
} from "#src/tui/action.ts";
import { opened } from "#src/tui/actions/opened.ts";
import { chat } from "#src/tui/chat.ts";
import {
  controlsField,
  outField,
  parallelField,
  parseControls,
  parsedField,
  withParallel,
} from "#src/tui/fields.ts";

const GROUP = "Analysis";
/** The session's memory of the assessor's name, so each review does not ask again. */
const map: TuiAction = {
  id: "map",
  lane: "background",
  title: "Map evidence to controls",
  group: GROUP,
  slash: "map",
  keywords: "aa map propose outcomes proposals",
  restField: "controls",
  cancellable: true,
  fields: [controlsField("Controls", "leave empty for every control in scope"), parallelField],
  async run(context, values) {
    const engagement = opened(context);
    const wanted = parsedField(values, "controls", "Controls", parseControls);
    if (!wanted.ok) return showError(context, "Map", wanted.error);
    const deps = withParallel(context.deps, values);
    if (!deps.ok) return showError(context, "Map", deps.error);
    context.work.stage("Running the deterministic rules");
    const mapped = await mapControls(engagement, deps.value, wanted.value, context.work.progress);
    report(context, "Map", mapped, renderMapText);
  },
};

const gaps: TuiAction = {
  id: "gaps",
  lane: "background",
  title: "Find gaps and draft requests",
  group: GROUP,
  slash: "gaps",
  keywords: "aa gaps rfi requests rules",
  cancellable: true,
  fields: [
    {
      kind: "toggle",
      name: "rulesOnly",
      label: "Rules only, with no model",
      hint: "faster; drafts requests but proposes no outcomes",
    },
    {
      kind: "text",
      name: "limit",
      label: "Most controls to propose for",
      initial: String(GAP_CONTROLS),
      hint: "1 to 100",
    },
    {
      kind: "text",
      name: "asOf",
      label: "Day of the chase list",
      placeholder: "today",
      hint: "YYYY-MM-DD",
    },
    outField("Also write to", "a new .md or .xlsx file"),
    parallelField,
  ],
  async run(context, values) {
    const engagement = opened(context);
    const limit = parsedField(values, "limit", "Most controls", parseLimit);
    if (!limit.ok) return showError(context, "Gaps", limit.error);
    const asOf = parsedField(values, "asOf", "Day of the chase list", parseDate);
    if (!asOf.ok) return showError(context, "Gaps", asOf.error);
    const out = parsedField(values, "out", "Also write to", parseOut);
    if (!out.ok) return showError(context, "Gaps", out.error);
    const deps = withParallel(context.deps, values);
    if (!deps.ok) return showError(context, "Gaps", deps.error);
    context.work.stage("Running the deterministic rules");
    const result = await findGaps(engagement, deps.value, {
      asOf: asOf.value ?? today(context.deps.clock),
      out: out.value,
      limit: flagOf(values, "rulesOnly") ? undefined : (limit.value ?? GAP_CONTROLS),
      onProgress: context.work.progress,
    });
    report(context, "Gaps", result, renderGapsText);
  },
};

/** The assessor's name: remembered for the session after the first review, else asked. */
async function nameFor(context: ActionContext): Promise<string | null> {
  const known = context.remembered.get(ASSESSOR_KEY);
  const typed = await context.deps.prompter.text({
    message: "Your name, recorded with each decision",
    ...(known !== undefined && { defaultValue: known }),
    validate: (value) => (assessorName(value).ok ? undefined : "Type your name on one line"),
  });
  const name = typed.ok ? assessorName(typed.value) : typed;
  if (!name.ok) return null;
  context.remembered.set(ASSESSOR_KEY, name.value);
  return name.value;
}

/**
 * `aa review`, drawn in place of the conversation. Its own idle lock runs while it shows, as in
 * the CLI; when that lock fires, the app shows its locked screen once the review screen closes.
 */
const review: TuiAction = {
  id: "review",
  lane: "beside",
  title: "Review the proposals",
  group: GROUP,
  slash: "review",
  keywords: "aa review accept edit reject decide",
  shortcut: "Ctrl-R",
  fields: [],
  async run(context) {
    const engagement = opened(context);
    const minutes = idleMinutes(context.deps.env);
    if (!minutes.ok) return showError(context, "Review", minutes.error);
    const assessor = await nameFor(context);
    if (assessor === null) return;
    context.work.stage("Reviewing: q goes back to the conversation");
    const result = await runReview(engagement, context.deps, {
      assessor,
      idleMinutes: minutes.value,
      othersRunning: context.app.othersRunning,
    });
    report(context, "Review", result, renderReviewText);
    if (result.ok && result.value.idleLockedAfter !== null) context.app.lock("idle");
  },
};

/** `/ask` with a form, for a question with a slash in front; plain text in the input box asks too. */
const ask: TuiAction = {
  id: "ask",
  lane: "beside",
  title: "Ask a question",
  group: GROUP,
  slash: "ask",
  keywords: "aa ask question answer chat",
  restField: "question",
  fields: [
    {
      kind: "text",
      name: "question",
      label: "Question",
      required: true,
      hint: "in your own words; the answer quotes the evidence",
    },
    { kind: "text", name: "asOf", label: "Assessment cutoff", hint: "YYYY-MM-DD (optional)" },
  ],
  async run(context, values) {
    const question = values.question;
    const asOf = parsedField(values, "asOf", "Assessment cutoff", parseDate);
    if (!asOf.ok) return showError(context, "Ask", asOf.error);
    context.work.stage("Searching the evidence");
    await chat(
      context.store,
      opened(context),
      context.deps,
      typeof question === "string" ? question : "",
      context.results,
      asOf.value,
    );
  },
};

export const ANALYSIS_ACTIONS: readonly TuiAction[] = [ask, map, gaps, review];

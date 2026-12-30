import { map, ok, type PlainDate, type Result } from "@aa/core";
import type { OpenEngagement } from "#src/engagement/session.ts";
import { parseDate } from "#src/options.ts";
import { type ExportTarget, parseOut } from "#src/rules/export.ts";
import { renderRfiText } from "#src/rules/render.ts";
import { changeRequest, raiseRequests, requestOf, rfiReport } from "#src/rules/rfis.ts";
import { today } from "#src/rules/task.ts";
import {
  type ActionContext,
  flagOf,
  optionalText,
  report,
  showError,
  type TuiAction,
  textOf,
} from "#src/tui/action.ts";
import { opened } from "#src/tui/actions/opened.ts";
import {
  controlsField,
  outField,
  parseControls,
  parsedField,
  requiredField,
} from "#src/tui/fields.ts";

const GROUP = "Requests for information";

const dateField = (name: string, label: string) =>
  ({ kind: "text", name, label, placeholder: "today", hint: "YYYY-MM-DD" }) as const;
const numberField = {
  kind: "text",
  name: "number",
  label: "Request number",
  required: true,
  hint: "as the log shows it",
  placeholder: "RFI-001",
} as const;

/** Runs `change`, then shows the log as of `asOf`, as `aa rfi` does after every command. */
async function thenLog(
  context: ActionContext,
  title: string,
  asOf: PlainDate,
  change: (engagement: OpenEngagement) => Promise<Result<number>>,
  out?: ExportTarget,
): Promise<void> {
  const engagement = opened(context);
  const raised = await change(engagement);
  const result = raised.ok ? await rfiReport(engagement, asOf, raised.value, out) : raised;
  report(context, title, result, renderRfiText);
}

const list: TuiAction = {
  id: "rfi-list",
  lane: "beside",
  title: "Requests: log and chase list",
  group: GROUP,
  slash: "rfi",
  keywords: "aa rfi list chase log",
  fields: [
    dateField("asOf", "Day of the chase list"),
    outField("Also write to", "a new .md or .xlsx file"),
  ],
  async run(context, values) {
    const asOf = parsedField(values, "asOf", "Day of the chase list", parseDate);
    if (!asOf.ok) return showError(context, "Requests", asOf.error);
    const out = parsedField(values, "out", "Also write to", parseOut);
    if (!out.ok) return showError(context, "Requests", out.error);
    const day = asOf.value ?? today(context.deps.clock);
    await thenLog(context, "Requests", day, async () => ok(0), out.value);
  },
};

const add: TuiAction = {
  id: "rfi-add",
  // Requests from the gaps run the rules over every file, so not while an ingest adds some.
  lane: (values) => (flagOf(values, "fromGaps") ? "background" : "beside"),
  turn: "rfi",
  title: "Requests: raise one, or those drafted from the gaps",
  group: GROUP,
  slash: "rfi-add",
  keywords: "aa rfi add raise new request",
  restField: "question",
  fields: [
    {
      kind: "text",
      name: "question",
      label: "Request",
      hint: "in your words; leave empty with From the gaps",
    },
    controlsField("Controls it resolves", "separated by commas"),
    {
      kind: "toggle",
      name: "fromGaps",
      label: "From the gaps: raise every drafted request not raised yet",
      hint: "drafted when you find gaps",
    },
    dateField("due", "Due"),
    dateField("raised", "Raised on"),
  ],
  async run(context, values) {
    const controls = parsedField(values, "controls", "Controls", parseControls);
    if (!controls.ok) return showError(context, "Raise", controls.error);
    const due = parsedField(values, "due", "Due", parseDate);
    if (!due.ok) return showError(context, "Raise", due.error);
    const raised = parsedField(values, "raised", "Raised on", parseDate);
    if (!raised.ok) return showError(context, "Raise", raised.error);
    const request = requestOf(
      optionalText(values, "question"),
      flagOf(values, "fromGaps"),
      controls.value ?? [],
    );
    if (!request.ok) return showError(context, "Raise", request.error);
    const raisedAt = raised.value ?? today(context.deps.clock);
    context.work.stage("Raising the requests");
    await thenLog(context, "Raised", raisedAt, (engagement) =>
      raiseRequests(engagement, context.deps, request.value, { raisedAt, due: due.value }),
    );
  },
};

const answer: TuiAction = {
  id: "rfi-answer",
  lane: "beside",
  turn: "rfi",
  title: "Requests: record an answer",
  group: GROUP,
  slash: "rfi-answer",
  keywords: "aa rfi answer reply client",
  restField: "number",
  fields: [
    numberField,
    {
      kind: "text",
      name: "answer",
      label: "Answer",
      required: true,
      hint: "the client's answer; kept encrypted",
    },
  ],
  async run(context, values) {
    const text = requiredField(values, "answer", "Answer", (value) => value);
    if (!text.ok) return showError(context, "Answer", text.error);
    const change = { status: "answered", answer: text.value } as const;
    await thenLog(context, "Answered", today(context.deps.clock), async (engagement) =>
      map(await changeRequest(engagement, textOf(values, "number"), change), () => 0),
    );
  },
};

const close: TuiAction = {
  id: "rfi-close",
  lane: "beside",
  turn: "rfi",
  title: "Requests: close one",
  group: GROUP,
  slash: "rfi-close",
  keywords: "aa rfi close done",
  restField: "number",
  fields: [
    numberField,
    {
      kind: "text",
      name: "answer",
      label: "Answer, if not recorded yet",
      hint: "leave empty if an answer is recorded",
    },
    dateField("on", "Closed on"),
  ],
  async run(context, values) {
    const on = parsedField(values, "on", "Closed on", parseDate);
    if (!on.ok) return showError(context, "Close", on.error);
    const closedAt = on.value ?? today(context.deps.clock);
    const change = { status: "closed", answer: optionalText(values, "answer"), closedAt } as const;
    await thenLog(context, "Closed", closedAt, async (engagement) =>
      map(await changeRequest(engagement, textOf(values, "number"), change), () => 0),
    );
  },
};

export const RFI_ACTIONS: readonly TuiAction[] = [list, add, answer, close];

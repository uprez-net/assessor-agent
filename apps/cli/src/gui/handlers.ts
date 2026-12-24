import { aaError, type GuiRequest, type Result } from "@aa/core";
import { answerProblem, promptOf } from "#src/gui/bridge.ts";
import { guiActionSpec, listEngagements } from "#src/gui/catalog.ts";
import { evidenceDetail, listEvidence } from "#src/gui/evidence.ts";
import { checkEvidencePaths } from "#src/gui/evidence-paths.ts";
import { engagementHandlers } from "#src/gui/lifecycle.ts";
import { type Handler, on, type RequestContext } from "#src/gui/session.ts";
import { assessorName } from "#src/review/run.ts";
import { ASSESSOR_KEY } from "#src/tui/action.ts";
import { chat, forgetTurns } from "#src/tui/chat.ts";
import { NEEDS_ENGAGEMENT } from "#src/tui/session.ts";
import { checkUpdates } from "#src/update/flow.ts";

export const NO_ACTION = aaError("USER_NOT_FOUND", "There is no such action");
export const NO_PROMPT = aaError("USER_CONFLICT", "That question is no longer asked");
const LOCKED = aaError("USER_ENGAGEMENT_LOCKED", NEEDS_ENGAGEMENT);

/** Refuses with a user error when no engagement is open; true when one is. */
function needsOpen(context: RequestContext): boolean {
  if (context.session.opened() !== null) return true;
  context.fail(LOCKED);
  return false;
}

/** `runAction`: the action registry's own code, as `aa tui` runs it from its palette. */
const runAction = on<"runAction">(async (request, context) => {
  const action = context.options.actions.find((candidate) => candidate.id === request.actionId);
  if (action === undefined) return context.fail(NO_ACTION);
  if (action.engagement !== false && !needsOpen(context)) return;
  const target = context.target(action.id);
  await context.session.runner.run(action.title, action.cancellable === true, (work) =>
    action.run(
      {
        ...context.session.contextFor(work, context.app, target.results),
        failures: target.failures,
      },
      request.fields,
    ),
  );
});

/** `ask`: a question, answered only once every quote is checked (FR-21), as the terminal app does. */
const ask = on<"ask">(async (request, context) => {
  const opened = context.session.opened();
  if (opened === null) return context.fail(LOCKED);
  const results = context.target("ask").results;
  await context.session.runner.run("Answering from the evidence", false, async (work) => {
    work.stage("Searching the evidence");
    const { deps } = context.session.contextFor(work, context.app);
    await chat(context.store, opened, deps, request.question, results, request.asOf);
  });
});

/** A review decision or details recorded, as `--json` prints them, or why they were refused. */
function recorded(context: RequestContext, actionId: string, result: Result<unknown>): void {
  if (!result.ok) {
    context.fail(result.error);
    return;
  }
  context.options.emit({
    event: "result",
    requestId: context.id,
    actionId,
    title: "Review",
    data: result.value,
  });
}

/** `answerPrompt`: checked as the dialog checks it; a refused answer asks the same prompt again. */
const answerPrompt = on<"answerPrompt">(async (request, context) => {
  const dialog = context.store.get().dialog;
  if (dialog === null || dialog.id !== request.promptId) return context.fail(NO_PROMPT);
  const problem = answerProblem(dialog, request.answer);
  if (problem !== undefined) {
    context.options.emit({
      event: "prompt",
      requestId: context.id,
      prompt: promptOf(dialog, problem),
    });
    return;
  }
  context.store.answer(dialog.id, request.answer);
});

const evidenceList = on<"evidence.list">(async (_request, context) => {
  const opened = context.session.opened();
  if (opened === null) return context.fail(LOCKED);
  await context.session.runner.run("Listing the stored evidence", false, async () => {
    const items = await listEvidence(opened.store);
    if (items.ok)
      context.options.emit({ event: "evidence", requestId: context.id, items: items.value });
    else context.fail(items.error);
  });
});

const evidenceOne = on<"evidence.detail">(async (request, context) => {
  const opened = context.session.opened();
  if (opened === null) return context.fail(LOCKED);
  await context.session.runner.run("Opening the evidence file", false, async () => {
    const detail = await evidenceDetail(opened.store, request.fileId);
    if (detail.ok) {
      context.options.emit({ event: "evidenceDetail", requestId: context.id, ...detail.value });
    } else context.fail(detail.error);
  });
});

/** Every request the sidecar takes, by kind. */
export const GUI_HANDLERS: Readonly<Record<GuiRequest["request"], Handler>> = {
  ...engagementHandlers,
  listEngagements: on<"listEngagements">(async (_request, context) => {
    const listed = await listEngagements(context.options.dataRoot);
    if (listed.ok) {
      context.options.emit({ event: "engagements", requestId: context.id, items: listed.value });
    } else context.fail(listed.error);
  }),
  listActions: on<"listActions">(async (_request, context) => {
    const items = context.options.actions.map(guiActionSpec);
    context.options.emit({ event: "actions", requestId: context.id, items });
  }),
  runAction,
  ask,
  cancel: on<"cancel">(async (_request, context) => context.session.runner.cancel()),
  answerPrompt,
  "review.decide": on<"review.decide">(async (request, context) =>
    recorded(context, "review-decide", await context.review.decide(request.decision)),
  ),
  "review.details": on<"review.details">(async (request, context) =>
    recorded(context, "review-details", await context.review.details(request.details)),
  ),
  "review.close": on<"review.close">(async (_request, context) => context.review.close()),
  "evidence.list": evidenceList,
  "evidence.detail": evidenceOne,
  "evidence.check": on<"evidence.check">(async (request, context) => {
    const items = await checkEvidencePaths(request.paths);
    context.options.emit({ event: "evidenceChecks", requestId: context.id, items });
  }),
  "update.check": on<"update.check">(async (_request, context) => {
    const checked = await checkUpdates(context.deps.updates, context.ending);
    if (!checked.ok) return context.fail(checked.error);
    context.options.emit({ event: "update", requestId: context.id, report: checked.value });
  }),
  setIdleMinutes: on<"setIdleMinutes">(async (request, context) =>
    context.session.setIdleMinutes(request.minutes),
  ),
  setAssessor: on<"setAssessor">(async (request, context) => {
    const name = assessorName(request.name);
    if (!name.ok) return context.fail(name.error);
    context.session.remembered.set(ASSESSOR_KEY, name.value);
  }),
  clearConversation: on<"clearConversation">(async (_request, context) => {
    const opened = context.session.opened();
    if (opened !== null) forgetTurns(opened);
  }),
  activity: on<"activity">(async (_request, context) => {
    context.session.touch();
    context.review.activity();
  }),
  // Handled by the sidecar itself, before any handler: it must work while work runs.
  shutdown: async () => undefined,
};

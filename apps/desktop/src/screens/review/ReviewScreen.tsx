import { ControlDetails, Decision } from "@aa/core";
import {
  decided,
  detailed,
  type Intent,
  initialState,
  type KeyPress,
  moveTo,
  OUTCOME_FILTERS,
  type OutcomeFilter,
  pressKey,
  type ReviewItem,
  type ReviewState,
  refilter,
  refused,
  resized,
  STATUS_FILTERS,
  type StatusFilter,
  selectedItem,
} from "@aa/ui/pure";
import { useCallback, useEffect, useLayoutEffect, useRef, useState } from "react";
import { resultData } from "#src/engine/client.ts";
import { BlockedNote } from "#src/kit/BlockedNote.tsx";
import { EmptyState } from "#src/kit/Feedback.tsx";
import { ControlList, LIST_ROWS } from "#src/screens/review/ControlList.tsx";
import { ControlPane } from "#src/screens/review/ControlPane.tsx";
import { DecisionPanel } from "#src/screens/review/DecisionPanel.tsx";
import { keyPressOf, typedIntoField } from "#src/screens/review/review-keys.ts";
import { useApp, useAppState, useBlocked } from "#src/shell/context.ts";
import type { AppController } from "#src/state/controller.ts";
import { Button } from "#src/ui/button.tsx";
import { NativeSelect } from "#src/ui/input.tsx";

/** Records what the assessor did (P4): only these requests, sent by their own act, set an outcome. */
export async function record(
  app: AppController,
  intent: Intent,
): Promise<(state: ReviewState) => ReviewState> {
  if (intent.kind === "quit") {
    await app.request({ request: "review.close" });
    return (state) => state;
  }
  const reply =
    intent.kind === "decide"
      ? await app.request({ request: "review.decide", decision: intent.request })
      : await app.request({ request: "review.details", details: intent.request });
  const error = reply.errors[0];
  if (error !== undefined) return (state) => refused(state, `${error.message} (${error.code})`);
  if (intent.kind === "decide") {
    const decision = Decision.safeParse(resultData(reply, "review-decide"));
    return decision.success ? (state) => decided(state, decision.data) : (state) => state;
  }
  const details = ControlDetails.safeParse(resultData(reply, "review-details"));
  return details.success ? (state) => detailed(state, details.data) : (state) => state;
}

const ACTIONS = [
  { key: "a", label: "Accept" },
  { key: "e", label: "Edit" },
  { key: "r", label: "Reject" },
  { key: "d", label: "Details" },
  { key: "?", label: "Keys" },
] as const;

/** The open review queue: the list, the selected control, and what the assessor is doing. */
function Review({ items }: { items: readonly ReviewItem[] }) {
  const app = useApp();
  const [state, setState] = useState(() => initialState(items, LIST_ROWS));
  const current = useRef(state);
  current.current = state;
  const press = (key: KeyPress) => {
    const step = pressKey(current.current, key);
    setState(step.state);
    if (step.intent !== undefined) void record(app, step.intent).then((change) => setState(change));
  };
  const type = (text: string) => {
    const mode = current.current.mode;
    if (mode.kind !== "reason" && mode.kind !== "details") return;
    const cleared = { ...current.current, mode: { ...mode, text: "" } };
    setState(pressKey(cleared, { input: text }).state);
  };
  const item = selectedItem(state);
  const onRows = useCallback((rows: number) => setState((was) => resized(was, rows)), []);
  const region = useRef<HTMLElement>(null);
  const ismId = item?.control.ismId;
  const { mode } = state;
  const step = mode.kind === "details" ? mode.step : mode.kind;
  const drawn = useRef({ ismId, step });
  useLayoutEffect(() => {
    const before = drawn.current;
    drawn.current = { ismId, step };
    const el = region.current;
    if (el === null || (before.ismId === ismId && before.step === step)) return;
    // Another control, or a form that has just opened, is shown from its top.
    if (before.ismId !== ismId || step !== "browse") el.scrollTop = 0;
    // A step replaces what had the focus, so keep it here, where the review keys work.
    if (before.step !== step && !el.contains(document.activeElement))
      el.focus({ preventScroll: true });
  }, [ismId, step]);
  return (
    // The review keys work anywhere on the screen but in a text field, as in the terminal app.
    // biome-ignore lint/a11y/noStaticElementInteractions: a keyboard scope for the review keys; every key also has a button
    <div
      className="review"
      onKeyDown={(event) => {
        if (typedIntoField(event.target) && event.key !== "Escape") return;
        const key = keyPressOf(event);
        if (key === null) return;
        event.preventDefault();
        press(key);
      }}
    >
      <div className="review-tools">
        <label className="field-inline">
          Status
          <NativeSelect
            value={state.filter.status}
            onChange={(e) =>
              setState(
                refilter(state, state.items, {
                  ...state.filter,
                  status: e.target.value as StatusFilter,
                }),
              )
            }
          >
            {STATUS_FILTERS.map((status) => (
              <option key={status} value={status}>
                {status.replace("-", " ")}
              </option>
            ))}
          </NativeSelect>
        </label>
        <label className="field-inline">
          Outcome
          <NativeSelect
            value={state.filter.outcome}
            onChange={(e) =>
              setState(
                refilter(state, state.items, {
                  ...state.filter,
                  outcome: e.target.value as OutcomeFilter,
                }),
              )
            }
          >
            {OUTCOME_FILTERS.map((outcome) => (
              <option key={outcome} value={outcome}>
                {outcome}
              </option>
            ))}
          </NativeSelect>
        </label>
        <span role="status" className="table-count">
          {state.visible.length} of {state.items.length} controls
        </span>
        <Button variant="secondary" onClick={() => press({ input: "q" })}>
          Close review
        </Button>
      </div>
      {state.message !== undefined && (
        <p className="review-message" role="status">
          {state.message}
        </p>
      )}
      <div className="review-body">
        <ControlList
          state={state}
          onSelect={(cursor) => setState(moveTo(state, cursor))}
          onRows={onRows}
        />
        <div className="review-detail">
          {item === undefined ? (
            <EmptyState title="No control matches the filters" icon="search">
              Clear a filter or widen the search to see more controls.
            </EmptyState>
          ) : (
            <>
              <div className="review-actions">
                {ACTIONS.map((action) => (
                  <Button
                    key={action.key}
                    variant={action.key === "a" ? "default" : "secondary"}
                    aria-keyshortcuts={action.key}
                    disabled={state.mode.kind !== "browse"}
                    onClick={() => press({ input: action.key })}
                  >
                    {action.label}
                  </Button>
                ))}
              </div>
              <section
                ref={region}
                className="review-scroll"
                aria-label="The selected control"
                // biome-ignore lint/a11y/noNoninteractiveTabindex: a scrolling region must take keyboard focus (WCAG 2.1.1)
                tabIndex={0}
              >
                <DecisionPanel state={state} press={press} type={type} />
                <ControlPane item={item} />
              </section>
            </>
          )}
        </div>
      </div>
    </div>
  );
}

/**
 * Review (P14-T11): the assessor decides every outcome (P4). Opens `aa review`'s own queue through
 * the engine, then accept, edit, reject and details are recorded by `aa review`'s own handlers.
 * Nothing the model wrote is an outcome until the assessor acts.
 */
export function ReviewScreen() {
  const app = useApp();
  const review = useAppState((state) => state.review);
  const blocked = useBlocked({ request: "runAction", actionId: "review" });
  useEffect(
    () => () => void (app.state.get().review !== null && app.request({ request: "review.close" })),
    [app],
  );
  if (review === null)
    return (
      <EmptyState
        title="Review the proposals"
        action={
          <>
            <Button
              disabled={blocked !== null}
              onClick={() => void app.run("review", {}, "Review")}
            >
              Open the review queue
            </Button>
            <BlockedNote blocked={blocked} />
          </>
        }
      >
        Every control with a proposal or a decision. Accept, edit or reject each; the model only
        proposes.
      </EmptyState>
    );
  return <Review items={review.items as ReviewItem[]} />;
}

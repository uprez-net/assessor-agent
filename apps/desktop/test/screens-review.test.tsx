import { describe, expect, test } from "bun:test";
import { initialState, pressKey, type ReviewItem } from "@aa/ui/pure";
import fc from "fast-check";
import { renderToStaticMarkup } from "react-dom/server";
import { ControlList } from "#src/screens/review/ControlList.tsx";
import { ControlPane } from "#src/screens/review/ControlPane.tsx";
import { DecisionPanel } from "#src/screens/review/DecisionPanel.tsx";
import { record } from "#src/screens/review/ReviewScreen.tsx";
import { keyPressOf } from "#src/screens/review/review-keys.ts";
import { AppController } from "#src/state/controller.ts";
import { fakeTransport, memoryStorage } from "./support.ts";

const PROPOSAL = "01a296a5-65be-77f4-8108-b822e0599c51";
const item = (n: number, withProposal = true): ReviewItem =>
  ({
    control: { ismId: `ISM-${1000 + n}`, statement: `Synthetic statement ${n}.` },
    ...(withProposal && {
      proposal: {
        id: PROPOSAL,
        ismId: `ISM-${1000 + n}`,
        status: "proposed",
        outcome: "Effective",
        evidenceQuality: "Good",
        rationale: "The policy says so.",
        citations: [],
        guards: [],
        tools: [],
        memoryItemIds: [],
        model: "qwen3:8b",
        promptVersion: "map@1",
        createdAt: "2026-12-21T01:00:00Z",
      },
    }),
    evidence: [
      { file: "policies/access.md", text: "Line one\nMFA is on", spans: [{ start: 9, end: 18 }] },
    ],
  }) as never;

const noop = () => undefined;

describe("the review screen", () => {
  test("every key of the terminal review screen reads the same here", () => {
    expect(keyPressOf({ key: "ArrowDown" })).toEqual({ input: "", down: true });
    expect(keyPressOf({ key: "a" })).toEqual({ input: "a" });
    expect(keyPressOf({ key: "G" })).toEqual({ input: "G" });
    expect(keyPressOf({ key: "Escape" })).toEqual({ input: "", escape: true });
    expect(keyPressOf({ key: "k", ctrlKey: true })).toBeNull();
    expect(keyPressOf({ key: "Shift" })).toBeNull();
  });

  test("1,200 controls draw a screenful of rows, each with its status in words", () => {
    const items = Array.from({ length: 1_200 }, (_, n) => item(n, n % 2 === 0));
    const html = renderToStaticMarkup(
      <ControlList state={initialState(items, 10)} onSelect={noop} onRows={noop} />,
    );
    const rows = html.match(/class="review-row"/g) ?? [];
    expect(rows.length).toBeGreaterThan(0);
    expect(rows.length).toBeLessThan(40);
    expect(html).toContain("proposed");
    expect(html).toContain('aria-current="true"');
  });

  test("the control shows the proposal and marks every quoted range", () => {
    const html = renderToStaticMarkup(<ControlPane item={item(1)} />);
    expect(html).toContain("Effective");
    expect(html).toContain("The policy says so.");
    expect(html).toContain('<mark><span class="visually-hidden">[quoted] </span>MFA is on</mark>');
  });

  test("edit asks for an outcome, then a justification it will not save empty", () => {
    let state = initialState([item(1)], 10);
    state = pressKey(state, { input: "e" }).state;
    expect(
      renderToStaticMarkup(<DecisionPanel state={state} press={noop} type={noop} />),
    ).toContain("Your outcome");
    state = pressKey(state, { input: "", enter: true }).state;
    expect(
      renderToStaticMarkup(<DecisionPanel state={state} press={noop} type={noop} />),
    ).toContain("(required)");
    const empty = pressKey(state, { input: "", enter: true });
    expect(empty.intent).toBeUndefined();
    expect(empty.state.message).toContain("justification");
  });

  test("accept with no proposed outcome is refused with the CLI's words", () => {
    const step = pressKey(initialState([item(1, false)], 10), { input: "a" });
    expect(step.intent).toBeUndefined();
    expect(step.state.message).toContain("Nothing to accept");
  });

  test("a recorded decision updates the list; a refusal says why", async () => {
    const transport = fakeTransport();
    const app = new AppController(transport, memoryStorage());
    const decision = {
      id: "01a296a5-65be-77f4-8108-b822e0599c61",
      proposalId: PROPOSAL,
      ismId: "ISM-1001",
      action: "accept",
      outcome: "Effective",
      assessor: "Synthetic Assessor",
      at: "2026-12-21T02:00:00Z",
    };
    transport.reply = () => [
      { event: "result", actionId: "review-decide", title: "Review", data: decision },
    ];
    const request = { ismId: "ISM-1001", proposalId: PROPOSAL, action: "accept" } as never;
    const apply = await record(app, { kind: "decide", request });
    const state = apply(initialState([item(1)], 10));
    expect(state.items[0]?.decision?.action).toBe("accept");
    expect(transport.sent.at(-1)).toMatchObject({ request: "review.decide" });
    transport.reply = () => [
      { event: "error", code: "USER_CONFLICT", exitCode: 1, message: "Not open" },
    ];
    const refusedState = (await record(app, { kind: "decide", request }))(
      initialState([item(1)], 10),
    );
    expect(refusedState.message).toBe("Not open (USER_CONFLICT)");
  });

  test("any key press keeps the cursor on a row", () => {
    fc.assert(
      fc.property(
        fc.array(fc.constantFrom("j", "k", "g", "G", "f", "o"), { maxLength: 40 }),
        (keys) => {
          let state = initialState([item(1), item(2), item(3, false)], 2);
          for (const input of keys) state = pressKey(state, { input }).state;
          expect(state.cursor).toBeGreaterThanOrEqual(0);
          expect(state.cursor).toBeLessThanOrEqual(Math.max(0, state.visible.length - 1));
        },
      ),
    );
  });
});

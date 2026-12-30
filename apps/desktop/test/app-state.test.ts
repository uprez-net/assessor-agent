import { describe, expect, test } from "bun:test";
import { EngagementId, type GuiEvent } from "@aa/core";
import {
  type AppState,
  applyEvent,
  initialState,
  MAX_LOG,
  stopping,
} from "#src/state/app-state.ts";

const apply = (events: GuiEvent[], start: AppState = initialState, now = 1_000) =>
  events.reduce((state, event, index) => applyEvent(state, event, now + index), start);

const ENGAGEMENT = {
  id: EngagementId.parse("01a296a5-65be-77f4-8108-b822e0599c1d"),
  name: "Synthetic Widgets Pty Ltd",
  classification: "P" as const,
  ismVersion: "2000.06",
};

describe("the webview's state", () => {
  test("each job shows its own stages, each closed when the next starts, and its progress", () => {
    const state = apply([
      { event: "work", title: "Ingest evidence", cancellable: true, requestId: 1 },
      { event: "work", title: "Ask", cancellable: false, requestId: 2 },
      { event: "stage", label: "Hashing", requestId: 1 },
      { event: "stage", label: "Searching", requestId: 2 },
      { event: "progress", done: 1, total: 4, requestId: 1 },
      { event: "stage", label: "Parsing", requestId: 1 },
    ]);
    const [ingest, ask] = state.jobs;
    expect(ask?.stages.map((s) => [s.label, s.endedAt])).toEqual([["Searching", undefined]]);
    expect(ask?.progress).toBeUndefined();
    expect(ingest?.stages.map((s) => [s.label, s.endedAt !== undefined])).toEqual([
      ["Hashing", true],
      ["Parsing", false],
    ]);
    expect(ingest?.progress).toEqual({ done: 1, total: 4 });
    // Stop marks the job it names, and only one that can stop.
    expect(stopping(stopping(state, 1), 2).jobs.map((job) => job.stopping)).toEqual([true, false]);
    const ended = apply([{ event: "workEnded", failed: true, requestId: 1 }], state);
    expect(ended.jobs.map((job) => job.id)).toEqual([2]);
  });

  test("a lock clears every view that came from the engagement", () => {
    const open = apply([
      { event: "header", engagement: ENGAGEMENT, segments: [] },
      { event: "idleTick", secondsLeft: 900 },
      { event: "output", title: "Search", text: "a client sentence", tone: "plain" },
      { event: "prompt", prompt: { promptId: 1, kind: "text", title: "Name" } },
      { event: "review", title: "x", items: [{}] },
    ]);
    expect(open.engagement).toEqual(ENGAGEMENT);
    expect(open.lockAt).toBe(1_000 + 1 + 900_000);
    const locked = apply([{ event: "locked", reason: "idle" }], open);
    expect(locked).toMatchObject({
      engagement: null,
      locked: "idle",
      log: [],
      prompts: [],
      review: null,
      lockAt: null,
    });
  });

  test("a refused answer replaces its prompt; a closed prompt goes", () => {
    const state = apply([
      { event: "prompt", prompt: { promptId: 3, kind: "text", title: "Name" } },
      { event: "prompt", prompt: { promptId: 3, kind: "text", title: "Name", error: "Type it" } },
    ]);
    expect(state.prompts).toEqual([{ promptId: 3, kind: "text", title: "Name", error: "Type it" }]);
    expect(apply([{ event: "promptClosed", promptId: 3 }], state).prompts).toEqual([]);
  });

  test("keeps at most the newest log entries, as the terminal app does", () => {
    const notices: GuiEvent[] = Array.from({ length: MAX_LOG + 5 }, (_, i) => ({
      event: "notice",
      text: `n${i}`,
      tone: "info",
    }));
    const state = apply(notices);
    expect(state.log).toHaveLength(MAX_LOG);
    expect(state.log.at(-1)?.text).toBe(`n${MAX_LOG + 4}`);
  });
});

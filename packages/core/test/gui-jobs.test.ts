import { describe, expect, test } from "bun:test";
import { jobOf, stillRunning } from "#src/index.ts";

describe("the job a request runs as (#302)", () => {
  const actions = [
    { id: "map", lane: "background" },
    { id: "rfi-add", lane: "beside", turn: "rfi", backgroundIf: "fromGaps" },
    { id: "export" },
  ] as const;
  const run = (actionId: string, fields = {}) =>
    jobOf({ request: "runAction", actionId, fields }, actions);

  test("an action says its lane and turn; one that does not, or is unknown, runs alone", () => {
    expect(run("map")).toEqual({ lane: "background", turn: "map" });
    expect(run("export")).toEqual({ lane: "alone", turn: "export" });
    expect(run("unknown")).toEqual({ lane: "alone" });
  });

  test("a switch that is on can make it background work", () => {
    expect(run("rfi-add")).toEqual({ lane: "beside", turn: "rfi" });
    expect(run("rfi-add", { fromGaps: false })).toEqual({ lane: "beside", turn: "rfi" });
    expect(run("rfi-add", { fromGaps: true })).toEqual({ lane: "background", turn: "rfi" });
  });

  test("any other request has a fixed job, and a control request none", () => {
    expect(jobOf({ request: "ask" }, actions)).toEqual({ lane: "beside", turn: "ask" });
    expect(jobOf({ request: "cancel" }, actions)).toBeNull();
  });

  test("a refusal offers Stop only when it ends the work", () => {
    expect(stillRunning({ title: "Map", cancellable: true })).toContain("press Stop");
    expect(stillRunning({ title: "Export", cancellable: false })).not.toContain("Stop");
  });
});

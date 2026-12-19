import { describe, expect, test } from "bun:test";
import fc from "fast-check";
import {
  SETUP_STEPS,
  type SetupEvent,
  setupRunning,
  startSetup,
  stepLabel,
  stepOf,
  stepSetup,
} from "#src/setup/steps.ts";

const event = fc.constantFrom<SetupEvent>({ kind: "next" }, { kind: "back" }, { kind: "leave" });

describe("aa setup steps (P13-T2)", () => {
  test("next walks the six steps in order and finishes after the summary", () => {
    let progress = startSetup();
    const seen = [stepOf(progress)];
    while (setupRunning(progress)) {
      progress = stepSetup(progress, { kind: "next" });
      if (setupRunning(progress)) seen.push(stepOf(progress));
    }
    expect(seen).toEqual([...SETUP_STEPS]);
    expect(progress.finished).toBe(true);
    expect(stepLabel(startSetup())).toBe("1 of 6 · Welcome");
  });

  test("back stops at the welcome step; leave ends at once", () => {
    expect(stepSetup(startSetup(), { kind: "back" })).toEqual(startSetup());
    const left = stepSetup(stepSetup(startSetup(), { kind: "next" }), { kind: "leave" });
    expect(left.left).toBe(true);
    expect(setupRunning(left)).toBe(false);
  });

  test("any run of events stays on a real step, moves one step at a time, and never restarts", () => {
    fc.assert(
      fc.property(fc.array(event, { maxLength: 60 }), (events) => {
        let progress = startSetup();
        for (const next of events) {
          const after = stepSetup(progress, next);
          expect(after.index).toBeGreaterThanOrEqual(0);
          expect(after.index).toBeLessThan(SETUP_STEPS.length);
          expect(Math.abs(after.index - progress.index)).toBeLessThanOrEqual(1);
          if (!setupRunning(progress)) expect(after).toEqual(progress);
          progress = after;
        }
      }),
    );
  });
});

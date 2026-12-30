import { describe, expect, test } from "bun:test";
import fc from "fast-check";
import { createLimiter, sharedPer } from "#src/index.ts";

describe("createLimiter", () => {
  test("starts tasks in arrival order, none beside more tasks than its own limit", async () => {
    const task = fc.record({ limit: fc.integer({ min: 1, max: 4 }), ticks: fc.nat(4) });
    await fc.assert(
      fc.asyncProperty(fc.array(task, { maxLength: 25 }), async (tasks) => {
        const limiter = createLimiter();
        const started: number[] = [];
        let running = 0;
        await Promise.all(
          tasks.map(({ limit, ticks }, index) =>
            limiter.run(async () => {
              started.push(index);
              running += 1;
              expect(running).toBeLessThanOrEqual(limit);
              for (let tick = 0; tick < ticks; tick++) await Promise.resolve();
              running -= 1;
            }, limit),
          ),
        );
        expect(started).toEqual(tasks.map((_, index) => index));
      }),
    );
  });

  test("runs up to the limit at once, and one at a time by default or for a bad limit", async () => {
    for (const [limit, most] of [
      [3, 3],
      [undefined, 1],
      [0, 1],
      [1.5, 1],
    ] as const) {
      const limiter = createLimiter();
      let running = 0;
      let peak = 0;
      const task = async () => {
        running += 1;
        peak = Math.max(peak, running);
        await Bun.sleep(1);
        running -= 1;
      };
      await Promise.all(Array.from({ length: 6 }, () => limiter.run(task, limit)));
      expect(peak).toBe(most);
    }
  });

  test("a task that throws frees its place", async () => {
    const limiter = createLimiter();
    const failed = limiter.run(() => Promise.reject(new Error("synthetic")));
    const next = limiter.run(async () => "ran");
    await expect(failed).rejects.toThrow("synthetic");
    expect(await next).toBe("ran");
  });
});

test("sharedPer gives each owner one value of its own", () => {
  const limiterOf = sharedPer<object, object>(() => ({}));
  const [a, b] = [{}, {}];
  expect(limiterOf(a)).toBe(limiterOf(a));
  expect(limiterOf(a)).not.toBe(limiterOf(b));
});

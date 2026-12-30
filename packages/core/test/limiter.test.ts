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
            limiter.run(
              async () => {
                started.push(index);
                running += 1;
                expect(running).toBeLessThanOrEqual(limit);
                for (let tick = 0; tick < ticks; tick++) await Promise.resolve();
                running -= 1;
              },
              { limit },
            ),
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
      await Promise.all(Array.from({ length: 6 }, () => limiter.run(task, { limit })));
      expect(peak).toBe(most);
    }
  });

  test("a full group lets other groups past, but never its own later tasks", async () => {
    const limiter = createLimiter();
    const gates = Array.from({ length: 5 }, () => Promise.withResolvers<void>());
    const started: number[] = [];
    const start = (index: number, key: string, limit: number) =>
      limiter.run(
        () => {
          started.push(index);
          return gates[index]?.promise ?? Promise.resolve();
        },
        { limit: 4, group: { key, limit } },
      );
    const runs = [
      start(0, "embeddings", 1),
      start(1, "embeddings", 1),
      start(2, "chat", 4),
      start(3, "embeddings", 1),
      start(4, "chat", 4),
    ];
    await Bun.sleep(1);
    expect(started).toEqual([0, 2, 4]);
    gates[0]?.resolve();
    await runs[0];
    await Bun.sleep(1);
    expect(started).toEqual([0, 2, 4, 1]);
    for (const gate of gates) gate.resolve();
    await Promise.all(runs);
    expect(started).toEqual([0, 2, 4, 1, 3]);
  });

  test("a waiting task whose signal aborts leaves the queue at once, and the rest go on", async () => {
    const limiter = createLimiter();
    const gate = Promise.withResolvers<string>();
    const first = limiter.run(() => gate.promise);
    const stop = new AbortController();
    const cancel = { signal: stop.signal, result: () => "stopped" };
    const second = limiter.run(async () => "ran", { cancel });
    const third = limiter.run(async () => "third");
    stop.abort();
    expect(await second).toBe("stopped");
    expect(await limiter.run(async () => "ran", { cancel })).toBe("stopped");
    gate.resolve("first");
    expect(await Promise.all([first, third])).toEqual(["first", "third"]);
    // With nothing ahead of it a task starts, and sees the signal itself.
    expect(await limiter.run(async () => "ran", { cancel })).toBe("ran");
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

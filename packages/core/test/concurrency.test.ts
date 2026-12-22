import { describe, expect, test } from "bun:test";
import fc from "fast-check";
import { MAX_PARALLEL, mapInOrder, parallelOf } from "#src/index.ts";

describe("parallelOf", () => {
  test.each([
    [undefined, 1],
    [0, 1],
    [-3, 1],
    [1.5, 1],
    [4, 4],
    [99, MAX_PARALLEL],
  ])("%p gives %p", (n, expected) => expect(parallelOf(n)).toBe(expected));

  test.each([
    [8, 4, 4],
    [2, 4, 2],
    [undefined, 4, 1],
    [99, 64, MAX_PARALLEL],
  ])(
    "%p with a server of %p slots gives %p (never above its slots; SR-9 default 1)",
    (n, cap, expected) => expect(parallelOf(n, cap)).toBe(expected),
  );
});

describe("mapInOrder", () => {
  test("keeps the items' order and never runs more than the limit at once", async () => {
    await fc.assert(
      fc.asyncProperty(
        fc.array(fc.nat(5), { maxLength: 30 }),
        fc.integer({ min: 1, max: 6 }),
        async (delays, limit) => {
          let running = 0;
          let most = 0;
          const out = await mapInOrder(delays, limit, async (delay, index) => {
            running += 1;
            most = Math.max(most, running);
            await Bun.sleep(delay);
            running -= 1;
            return index;
          });
          expect(out).toEqual(delays.map((_, index) => index));
          expect(most).toBeLessThanOrEqual(limit);
        },
      ),
      { numRuns: 30 },
    );
  });

  test("a free worker takes the next item without waiting for a slow one", async () => {
    const started: number[] = [];
    await mapInOrder([50, 1, 1, 1], 2, async (delay, index) => {
      started.push(index);
      await Bun.sleep(delay);
    });
    expect(started).toEqual([0, 1, 2, 3]);
  });
});

import { describe, expect, test } from "bun:test";
import fc from "fast-check";
import { MAX_PARALLEL, mapInOrder, parallelOf, pipeInOrder } from "#src/index.ts";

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

  test("a free worker takes the next item while a slow one is still running", async () => {
    const slow = Promise.withResolvers<void>();
    const secondStarted = Promise.withResolvers<void>();
    const started: number[] = [];
    const done = mapInOrder([0, 1, 2], 2, async (item) => {
      started.push(item);
      if (item === 0) await slow.promise;
      if (item === 2) secondStarted.resolve();
      return item;
    });
    // Item 1 finishes at once; item 2 must start while item 0 is still held.
    await secondStarted.promise;
    expect(started).toEqual([0, 1, 2]);
    slow.resolve();
    expect(await done).toEqual([0, 1, 2]);
  });
});

describe("pipeInOrder", () => {
  test("commits in the items' order, with at most the limit started and not yet committed", async () => {
    await fc.assert(
      fc.asyncProperty(
        fc.array(fc.nat(5), { maxLength: 30 }),
        fc.integer({ min: 1, max: 6 }),
        async (delays, limit) => {
          let ahead = 0;
          let most = 0;
          const committed: number[] = [];
          const work = async (delay: number, index: number) => {
            ahead += 1;
            most = Math.max(most, ahead);
            await Bun.sleep(delay);
            return index;
          };
          const commit = async (result: number, index: number) => {
            expect(result).toBe(index);
            committed.push(index);
            ahead -= 1;
            return true;
          };
          await pipeInOrder(delays, limit, work, commit, async () => undefined);
          expect(committed).toEqual(delays.map((_, index) => index));
          expect(most).toBeLessThanOrEqual(limit);
        },
      ),
      { numRuns: 30 },
    );
  });

  test("a stop starts nothing new and hands every result already started to drop, in order", async () => {
    const started: number[] = [];
    const dropped: number[] = [];
    await pipeInOrder(
      [5, 1, 1, 1, 1, 1],
      3,
      async (delay, index) => {
        started.push(index);
        await Bun.sleep(delay);
        return index;
      },
      async (index) => index < 1,
      async (index) => {
        dropped.push(index);
      },
    );
    // 0 commits and starts 3; 1 says stop; 2 and 3 were started, so they are dropped.
    expect(started).toEqual([0, 1, 2, 3]);
    expect(dropped).toEqual([2, 3]);
  });

  test("with a limit of one, the next item starts only after the last is committed", async () => {
    const events: string[] = [];
    await pipeInOrder(
      [1, 1, 1],
      1,
      async (_delay, index) => {
        events.push(`work ${index}`);
        return index;
      },
      async (index) => {
        events.push(`commit ${index}`);
        return true;
      },
      async () => undefined,
    );
    expect(events).toEqual(["work 0", "commit 0", "work 1", "commit 1", "work 2", "commit 2"]);
  });
});

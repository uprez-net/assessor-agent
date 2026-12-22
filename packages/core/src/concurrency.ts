/** The most tasks `--parallel` may run at once (BUILD-SPEC, Concurrency; Amendment A5). */
export const MAX_PARALLEL = 16;

/**
 * `n` as a whole number from 1 to `MAX_PARALLEL`, and no more than `cap` (the parallel slots a
 * local server reports, #265) when one is known; anything else is 1, one request at a time (SR-9).
 */
export const parallelOf = (n: number | undefined, cap?: number): number =>
  n !== undefined && Number.isSafeInteger(n) && n >= 1
    ? Math.max(1, Math.min(n, MAX_PARALLEL, cap ?? MAX_PARALLEL))
    : 1;

/**
 * `run` over `items` with at most `limit` running at once, the results in the items' order
 * whatever order they finish in. Each worker takes the next item as soon as it is free, so one
 * slow item does not hold up the rest. A rejection rejects the whole at once; callers here pass
 * tasks that return `Result`s and never throw.
 */
export async function mapInOrder<T, R>(
  items: readonly T[],
  limit: number,
  run: (item: T, index: number) => Promise<R>,
): Promise<R[]> {
  const results = new Array<R>(items.length);
  let next = 0;
  const worker = async () => {
    while (next < items.length) {
      const index = next;
      next += 1;
      results[index] = await run(items[index] as T, index);
    }
  };
  const workers = Math.max(1, Math.min(Math.floor(limit) || 1, items.length));
  await Promise.all(Array.from({ length: workers }, worker));
  return results;
}

/**
 * `work` over `items` with at most `limit` running at once, each result handed to `commit` in the
 * items' order as soon as it and every earlier one are done (#270). At most `limit` results wait
 * at once, so memory stays bounded by the window, not the list. `commit` runs one at a time;
 * when it says `false` (stop) no new work starts, and the results already started are handed to
 * `drop` in order once they finish, so a caller can release what each holds. A rejection rejects
 * the whole; callers here pass tasks that return `Result`s and never throw.
 */
export async function pipeInOrder<T, R>(
  items: readonly T[],
  limit: number,
  work: (item: T, index: number) => Promise<R>,
  commit: (result: R, index: number) => Promise<boolean>,
  drop: (result: R, index: number) => Promise<void>,
): Promise<void> {
  const window = Math.max(1, Math.floor(limit) || 1);
  const started: Promise<R>[] = [];
  const start = (index: number) => {
    if (index < items.length) started[index] = work(items[index] as T, index);
  };
  for (let index = 0; index < window; index++) start(index);
  for (let index = 0; index < items.length; index++) {
    const result = await (started[index] as Promise<R>);
    if (!(await commit(result, index))) {
      for (let rest = index + 1; rest < started.length; rest++) {
        await drop(await (started[rest] as Promise<R>), rest);
      }
      return;
    }
    start(index + window);
  }
}

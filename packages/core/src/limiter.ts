/** How one task waits its turn in a `Limiter`. */
export interface TurnOptions<T> {
  /** It starts only while fewer than this many tasks are running; 1 by default (alone). */
  readonly limit?: number | undefined;
  /**
   * What it runs on, such as one model server, and how many tasks that takes at once. While the
   * group is full the task lets tasks of other groups past, so one busy server holds up no other.
   */
  readonly group?: { readonly key: string; readonly limit: number } | undefined;
  /** Once `signal` aborts, a task still waiting leaves the queue and `result` is its answer. */
  readonly cancel?:
    | { readonly signal: AbortSignal | undefined; readonly result: () => T | Promise<T> }
    | undefined;
}

/** Runs tasks a few at a time, the rest in arrival order (SR-9). */
export interface Limiter {
  run<T>(task: () => Promise<T>, options?: TurnOptions<T>): Promise<T>;
}

/** One at a time by default: model requests per engagement (BUILD-SPEC, Concurrency), and turns. */
const DEFAULT_LIMIT = 1;

interface Waiting {
  readonly slots: number;
  readonly group: TurnOptions<unknown>["group"];
  readonly start: () => void;
}

export function createLimiter(): Limiter {
  let active = 0;
  const inGroup = new Map<string, number>();
  const waiting: Waiting[] = [];

  /** Counts a task in (1) or out (-1). */
  const count = ({ group }: Waiting, by: 1 | -1) => {
    active += by;
    if (group !== undefined) inGroup.set(group.key, (inGroup.get(group.key) ?? 0) + by);
  };

  const startNext = () => {
    const full = new Set<string>();
    for (const entry of [...waiting]) {
      if (active >= entry.slots) return;
      const { group } = entry;
      if (group !== undefined) {
        if ((inGroup.get(group.key) ?? 0) >= group.limit) full.add(group.key);
        if (full.has(group.key)) continue;
      }
      waiting.splice(waiting.indexOf(entry), 1);
      count(entry, 1);
      entry.start();
    }
  };

  return {
    async run(task, { limit = DEFAULT_LIMIT, group, cancel } = {}) {
      const slots = Number.isSafeInteger(limit) && limit > 0 ? limit : DEFAULT_LIMIT;
      const turn = Promise.withResolvers<boolean>();
      const entry: Waiting = { slots, group, start: () => turn.resolve(true) };
      const leave = () => {
        const at = waiting.indexOf(entry);
        if (at < 0) return;
        waiting.splice(at, 1);
        turn.resolve(false);
        startNext();
      };
      waiting.push(entry);
      startNext();
      if (cancel?.signal?.aborted) leave();
      cancel?.signal?.addEventListener("abort", leave);
      const started = await turn.promise;
      cancel?.signal?.removeEventListener("abort", leave);
      if (!started && cancel !== undefined) return cancel.result();
      try {
        return await task();
      } finally {
        count(entry, -1);
        startNext();
      }
    },
  };
}

/**
 * One value per owner, such as an open store, made when first asked for and dropped with the
 * owner: what jobs that run side by side on one engagement share (#302).
 */
export function sharedPer<K extends WeakKey, V>(make: () => V): (owner: K) => V {
  const values = new WeakMap<K, V>();
  return (owner) => {
    const found = values.get(owner);
    if (found !== undefined) return found;
    const made = make();
    values.set(owner, made);
    return made;
  };
}

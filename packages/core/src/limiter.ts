/** Runs tasks a few at a time, the rest in arrival order (SR-9). */
export interface Limiter {
  /**
   * Runs `task` once fewer than `limit` tasks are running (1 by default: alone) and every task
   * that arrived before it has started, so none can jump the queue.
   */
  run<T>(task: () => Promise<T>, limit?: number): Promise<T>;
}

/** One at a time by default: model requests per engagement (BUILD-SPEC, Concurrency), and turns. */
const DEFAULT_LIMIT = 1;

export function createLimiter(): Limiter {
  let active = 0;
  const waiting: { readonly slots: number; readonly start: () => void }[] = [];
  const startNext = () => {
    for (let next = waiting[0]; next !== undefined && active < next.slots; next = waiting[0]) {
      waiting.shift();
      active += 1;
      next.start();
    }
  };
  return {
    async run(task, limit = DEFAULT_LIMIT) {
      const slots = Number.isSafeInteger(limit) && limit > 0 ? limit : DEFAULT_LIMIT;
      await new Promise<void>((start) => {
        waiting.push({ slots, start });
        startNext();
      });
      try {
        return await task();
      } finally {
        active -= 1;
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

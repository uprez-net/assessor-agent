import { useSyncExternalStore } from "react";

/** A value that changes, with listeners: the webview's one kind of shared state, in memory only. */
export interface Store<T> {
  get(): T;
  set(change: T | ((value: T) => T)): void;
  subscribe(listener: () => void): () => void;
}

export function createStore<T>(initial: T): Store<T> {
  let value = initial;
  const listeners = new Set<() => void>();
  return {
    get: () => value,
    set(change) {
      const next = typeof change === "function" ? (change as (value: T) => T)(value) : change;
      if (Object.is(next, value)) return;
      value = next;
      for (const listener of listeners) listener();
    },
    subscribe(listener) {
      listeners.add(listener);
      return () => listeners.delete(listener);
    },
  };
}

/** The store's value in a component, redrawn when it changes; `select` picks a part of it. */
export function useStore<T, S = T>(
  store: Store<T>,
  select: (value: T) => S = (v) => v as unknown as S,
): S {
  const snapshot = () => select(store.get());
  // The server snapshot is the same: the kit's tests draw screens to markup.
  return useSyncExternalStore(store.subscribe, snapshot, snapshot);
}

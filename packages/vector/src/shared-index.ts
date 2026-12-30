import { createLimiter, type Limiter, sharedPer } from "@aa/core";
import type { EngagementStore } from "@aa/store";

/**
 * What every `VectorIndex` open on one store shares, so that jobs side by side (an ingest and a
 * search, say) never write over each other's shards or read a shard mid-change (#302).
 */
export interface SharedIndex {
  /** Whole syncs, one at a time: only the sync in hand writes to the index. */
  readonly syncs: Limiter;
  /** Short turns on the stored index: loading it, storing one batch, one search. */
  readonly turns: Limiter;
  /** Goes up with every write; an index that last loaded or wrote another version is stale. */
  version: number;
  /** Goes up each time the index is emptied, by a rebuild. */
  emptied: number;
  /** Ingests and rebuilds syncing or waiting to: a search beside one uses keywords alone. */
  bulk: number;
}

export const sharedIndex = sharedPer<EngagementStore, SharedIndex>(() => ({
  syncs: createLimiter(),
  turns: createLimiter(),
  version: 0,
  emptied: 0,
  bulk: 0,
}));

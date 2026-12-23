import { describe, expect, test } from "bun:test";
import { EMBEDDING_DIMENSIONS, VECTOR_SHARD_CAPACITY } from "@aa/core";
import { aeadKeyLabel, deriveAeadKey } from "@aa/crypto";
import { EVIDENCE_FILES_TABLE, openStore } from "@aa/store";
import {
  evidenceRecord,
  insertBareChunks,
  newSession,
  tempDataRoot,
  unwrap,
} from "@aa/store/testing";
import { appendToShard, release, shardToFill } from "#src/append.ts";
import { headerFor, openVectorIndex } from "#src/index.ts";
import { INT8_SCALE, quantise, unitVector } from "#src/quantise.ts";
import { signTable } from "#src/sign-table.ts";

/**
 * The P3-T2 acceptance criteria: 200,000 synthetic vectors searched under 300 ms on CI x64, with
 * recall at 10 of at least 0.95 against exact search (every stored vector scored, no prefilter).
 * The synthetic corpus is clustered, as real embeddings are: 4,000 random centres with 50
 * vectors each scattered around them, stored in random order; each query is drawn near a centre.
 * A `.timed.test.ts` file runs on its own (`bun run test:timed`), never beside other test files,
 * so the budget is measured on an idle machine.
 */
const VECTORS = 200_000;
const CLUSTERS = 4_000;
const QUERIES = 12;
const SPREAD = 1.0;
const DIMS = EMBEDDING_DIMENSIONS;
const BUDGET_MS = 300;

/** A seeded PRNG (mulberry32) and standard normal samples from it (Box-Muller). */
function normals(seed: number) {
  let state = seed >>> 0;
  const uniform = () => {
    state = (state + 0x6d2b79f5) >>> 0;
    let t = state;
    t = Math.imul(t ^ (t >>> 15), t | 1);
    t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
    return ((t ^ (t >>> 14)) >>> 0) / 2 ** 32;
  };
  return {
    uniform,
    normal: () => Math.sqrt(-2 * Math.log(1 - uniform())) * Math.cos(2 * Math.PI * uniform()),
  };
}

function corpus() {
  const random = normals(0x5eed);
  const centres = Array.from({ length: CLUSTERS }, () =>
    Float32Array.from({ length: DIMS }, random.normal),
  );
  const near = (centre: Float32Array) =>
    centre.map((value) => value + SPREAD * random.normal()) as Float32Array;
  const data = new Int8Array(VECTORS * DIMS);
  for (let i = 0; i < VECTORS; i += 1) {
    const centre = centres[Math.floor(random.uniform() * CLUSTERS)] as Float32Array;
    data.set(quantise(near(centre), DIMS), i * DIMS);
  }
  const queries = Array.from({ length: QUERIES }, () =>
    near(centres[Math.floor(random.uniform() * CLUSTERS)] as Float32Array),
  );
  return { data, queries };
}

/** The exact top 10 positions: every stored vector scored against the unit query. */
function exactTop10(data: Int8Array, query: Float32Array): number[] {
  const unit = unitVector(query, DIMS);
  const scores = new Float64Array(VECTORS);
  for (let v = 0, at = 0; v < VECTORS; v += 1) {
    let dot = 0;
    for (let d = 0; d < DIMS; d += 1, at += 1) dot += (unit[d] ?? 0) * (data[at] ?? 0);
    scores[v] = dot / INT8_SCALE;
  }
  const top: number[] = [];
  const better = (a: number, b: number) => (scores[a] ?? 0) > (scores[b] ?? 0);
  for (let v = 0; v < VECTORS; v += 1) {
    if (top.length === 10 && !better(v, top[9] ?? 0)) continue;
    let at = Math.min(top.length, 9);
    while (at > 0 && better(v, top[at - 1] ?? 0)) at -= 1;
    top.splice(at, 0, v);
    top.length = Math.min(top.length, 10);
  }
  return top;
}

/** An index of `data` stored through the product's shard writer, one shard at a time. */
async function storedIndex(data: Int8Array) {
  const session = await newSession();
  const store = unwrap(await openStore(await tempDataRoot(), session));
  const file = evidenceRecord();
  unwrap(await store.insert(EVIDENCE_FILES_TABLE, file));
  const ids = insertBareChunks(store.paths.database, file.id, VECTORS);
  const key = unwrap(await deriveAeadKey(unwrap(session.rootKey()), aeadKeyLabel.vectors));
  const header = unwrap(headerFor("synthetic-embed", "synthetic-embed-q8", DIMS));
  const table = signTable(DIMS / 8);
  for (let start = 0; start < VECTORS; start += VECTOR_SHARD_CAPACITY) {
    const open = unwrap(await shardToFill(store, key, table, DIMS));
    const added = ids.slice(start, start + VECTOR_SHARD_CAPACITY).map((chunkId, i) => ({
      chunkId,
      vector: data.slice((start + i) * DIMS, (start + i + 1) * DIMS),
    }));
    unwrap(await appendToShard(store, key, header, table, open, added));
    release(open);
  }
  return { store, session, ids };
}

describe("the vector index at 200,000 vectors", () => {
  test("searches under 300 ms with recall at 10 of at least 0.95 against exact search", async () => {
    const { data, queries } = corpus();
    const { store, session, ids } = await storedIndex(data);
    const index = unwrap(await openVectorIndex(store, session));
    expect(index.size).toBe(VECTORS);
    const timings: number[] = [];
    let found = 0;
    for (const query of queries) {
      const started = performance.now();
      const hits = unwrap(await index.search(query, { limit: 10 }));
      timings.push(performance.now() - started);
      const exact = new Set(exactTop10(data, query).map((position) => ids[position]));
      found += hits.filter((hit) => exact.has(hit.chunkId)).length;
    }
    const recall = found / (queries.length * 10);
    const median = timings.sort((a, b) => a - b)[Math.floor(timings.length / 2)] ?? Infinity;
    console.info(`200k vectors: median search ${median.toFixed(1)} ms, recall@10 ${recall}`);
    expect(recall).toBeGreaterThanOrEqual(0.95);
    // The budget is for CI's x64 runners; elsewhere the time is only reported.
    if (process.arch === "x64") expect(median).toBeLessThan(BUDGET_MS);
  }, 300_000);
});

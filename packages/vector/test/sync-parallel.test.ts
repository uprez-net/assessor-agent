import { describe, expect, test } from "bun:test";
import { aaError, type Embedder, err, MAX_EMBED_TEXTS } from "@aa/core";
import { unwrap } from "@aa/store/testing";
import { headerFor, openVectorIndex } from "#src/index.ts";
import { locationOf } from "#src/sign-table.ts";
import { engagement, SERVER_MODEL, wordEmbedder } from "./support.ts";

/**
 * Concurrent embedding batches (#269, BUILD-SPEC Concurrency): up to `parallel` embedding calls
 * at once, their vectors stored in chunk order, progress after each batch, and a failure part-way
 * keeping what was stored before it.
 */
const TEXTS = Array.from(
  { length: 200 },
  (_, n) => `Synthetic chunk ${n} about backup control ${n % 7}.`,
);
const EXPECTED = unwrap(headerFor("synthetic-embed", SERVER_MODEL, 64));

/** `wordEmbedder`, slowed so calls overlap, counting the most in flight at once. */
function slowEmbedder(fail: (texts: readonly string[]) => boolean = () => false) {
  const base = wordEmbedder();
  let running = 0;
  const seen = { most: 0 };
  const embedder: Embedder = {
    async embed(request) {
      running += 1;
      seen.most = Math.max(seen.most, running);
      await Bun.sleep(15);
      running -= 1;
      if (fail(request.texts))
        return err(aaError("INTERNAL_MODEL_UNAVAILABLE", "synthetic outage"));
      return base.embedder.embed(request);
    },
  };
  return { embedder, seen };
}

describe("sync with parallel batches", () => {
  test("runs up to N embedding calls at once and stores the vectors in chunk order", async () => {
    const { store, session, chunks } = await engagement(TEXTS);
    const { embedder, seen } = slowEmbedder();
    const index = unwrap(await openVectorIndex(store, session));
    const progress: [number, number][] = [];
    const options = {
      parallel: 3,
      onProgress: (done: number, total: number) => progress.push([done, total]),
    };
    expect(unwrap(await index.sync(embedder, EXPECTED, options))).toBe(TEXTS.length);
    expect(seen.most).toBe(3);
    expect(progress).toEqual([
      [MAX_EMBED_TEXTS, 200],
      [2 * MAX_EMBED_TEXTS, 200],
      [3 * MAX_EMBED_TEXTS, 200],
      [200, 200],
    ]);
    const slots = Array.from({ length: TEXTS.length }, (_, position) => locationOf(position));
    const stored = unwrap(store.vectorIndex.chunksAt(slots));
    expect(stored).toEqual(chunks.map((chunk) => chunk.id).sort());
  });

  test("a failed batch keeps the batches stored before it; the next sync embeds the rest", async () => {
    const { store, session } = await engagement(TEXTS);
    // The second batch (chunks 64 to 127, in id order) fails.
    const failing = slowEmbedder((texts) => texts.includes(TEXTS[100] as string));
    const index = unwrap(await openVectorIndex(store, session));
    const failed = await index.sync(failing.embedder, EXPECTED, { parallel: 3 });
    expect(failed.ok ? null : failed.error.code).toBe("INTERNAL_MODEL_UNAVAILABLE");
    // Batch 1 is stored; batch 3 finished too but follows the failure, so it waits.
    expect(index.size).toBe(MAX_EMBED_TEXTS);
    const { embedder } = slowEmbedder();
    expect(unwrap(await index.sync(embedder, EXPECTED, { parallel: 3 }))).toBe(
      TEXTS.length - MAX_EMBED_TEXTS,
    );
    expect(index.size).toBe(TEXTS.length);
  });

  test("batches that finish out of order are still stored in chunk order", async () => {
    const { store, session, chunks } = await engagement(TEXTS.slice(0, 3 * MAX_EMBED_TEXTS));
    const base = wordEmbedder();
    const gates = [0, 1, 2].map(() => Promise.withResolvers<void>());
    let call = 0;
    // No gate opens before all three batches are inside `embed`, so they finish in reverse.
    const allStarted = Promise.withResolvers<void>();
    const embedder: Embedder = {
      async embed(request) {
        const mine = gates[call++];
        if (call === gates.length) allStarted.resolve();
        await mine?.promise;
        return base.embedder.embed(request);
      },
    };
    const index = unwrap(await openVectorIndex(store, session));
    const syncing = index.sync(embedder, EXPECTED, { parallel: 3 });
    await allStarted.promise;
    // The third batch is let go first, then the second, then the first.
    for (const gate of [...gates].reverse()) {
      gate.resolve();
      await Bun.sleep(5);
    }
    expect(unwrap(await syncing)).toBe(3 * MAX_EMBED_TEXTS);
    const slots = Array.from({ length: 3 * MAX_EMBED_TEXTS }, (_, position) =>
      locationOf(position),
    );
    expect(unwrap(store.vectorIndex.chunksAt(slots))).toEqual(chunks.map((c) => c.id).sort());
  });

  test("once the signal is aborted no new wave starts; the batches stored stay", async () => {
    const { store, session } = await engagement(TEXTS);
    const stop = new AbortController();
    const index = unwrap(await openVectorIndex(store, session));
    const options = { parallel: 1, signal: stop.signal, onProgress: () => stop.abort() };
    expect(unwrap(await index.sync(wordEmbedder().embedder, EXPECTED, options))).toBe(
      MAX_EMBED_TEXTS,
    );
    expect(index.size).toBe(MAX_EMBED_TEXTS);
  });

  test("by default, one call at a time (SR-9)", async () => {
    const { store, session } = await engagement(TEXTS.slice(0, 150));
    const { embedder, seen } = slowEmbedder();
    const index = unwrap(await openVectorIndex(store, session));
    expect(unwrap(await index.sync(embedder, EXPECTED))).toBe(150);
    expect(seen.most).toBe(1);
  });
});

import { describe, expect, test } from "bun:test";
import {
  type AaErrorCode,
  aaError,
  type Embedder,
  err,
  MAX_EMBED_TEXTS,
  ModelName,
} from "@aa/core";
import { CHUNKS_TABLE } from "@aa/store";
import { chunkRecord, unwrap } from "@aa/store/testing";
import { headerFor, INDEX_MISMATCH, INDEX_UPDATING, openVectorIndex } from "#src/index.ts";
import { locationOf } from "#src/sign-table.ts";
import { engagement, SERVER_MODEL, wordEmbedder, wordVector } from "./support.ts";

/**
 * Jobs side by side on one engagement (#302): each opens its own index on the same store. Their
 * syncs never write over each other, and a search beside them reads a whole index, never a part.
 */
const TEXTS = Array.from(
  { length: 150 },
  (_, n) => `Synthetic chunk ${n} about backup control ${n % 7}.`,
);
const EXPECTED = unwrap(headerFor("synthetic-embed", SERVER_MODEL, 64));
const QUERY = wordVector(TEXTS[3] as string);

/** `wordEmbedder`, held at its second call until `go`; `held` resolves once it is there. */
function heldEmbedder() {
  const base = wordEmbedder();
  const held = Promise.withResolvers<void>();
  const gate = Promise.withResolvers<void>();
  let calls = 0;
  const embedder: Embedder = {
    async embed(request) {
      calls += 1;
      if (calls === 2) {
        held.resolve();
        await gate.promise;
      }
      return base.embedder.embed(request);
    },
  };
  return { embedder, held: held.promise, go: gate.resolve };
}

describe("two indexes open on one store", () => {
  test("syncs at once embed each chunk once, and both see every vector", async () => {
    const { store, session, chunks } = await engagement(TEXTS);
    const { embedder, requests } = wordEmbedder();
    const open = async () => unwrap(await openVectorIndex(store, session));
    const [first, second] = [await open(), await open()];
    const counts = await Promise.all([
      first.sync(embedder, EXPECTED, { forSearch: true }),
      second.sync(embedder, EXPECTED, { forSearch: true }),
    ]);
    expect(counts.map(unwrap)).toEqual([TEXTS.length, 0]);
    expect(requests.flatMap((request) => request.texts)).toHaveLength(TEXTS.length);
    const slots = TEXTS.map((_, position) => locationOf(position));
    expect(unwrap(store.vectorIndex.chunksAt(slots))).toEqual(chunks.map((c) => c.id).sort());
    for (const index of [first, second, await open()]) {
      expect(unwrap(await index.search(QUERY))).toHaveLength(100);
      expect(index.size).toBe(TEXTS.length);
    }
  });

  test("an index loads what another stored before it appends or searches", async () => {
    const { store, session, file } = await engagement(TEXTS.slice(0, 10));
    const { embedder } = wordEmbedder();
    const first = unwrap(await openVectorIndex(store, session));
    const second = unwrap(await openVectorIndex(store, session));
    unwrap(await first.sync(embedder, EXPECTED));
    expect(unwrap(await second.search(QUERY))).toHaveLength(10);
    unwrap(await store.insert(CHUNKS_TABLE, chunkRecord(file.id, TEXTS[20] as string)));
    expect(unwrap(await second.sync(embedder, EXPECTED))).toBe(1);
    expect(unwrap(await first.search(QUERY))).toHaveLength(11);
  });

  test("beside an ingest with chunks left, a search is refused, embeds nothing and does not wait", async () => {
    const { store, session } = await engagement(TEXTS);
    const bulk = unwrap(await openVectorIndex(store, session));
    const search = unwrap(await openVectorIndex(store, session));
    const { embedder, held, go } = heldEmbedder();
    const syncing = bulk.sync(embedder, EXPECTED);
    await held;
    const own = wordEmbedder();
    expect(await search.sync(own.embedder, EXPECTED, { forSearch: true })).toEqual(
      err(INDEX_UPDATING),
    );
    // A search whose own sync came before the ingest finds out when it searches.
    expect(await search.search(QUERY, { expected: EXPECTED })).toEqual(err(INDEX_UPDATING));
    expect(own.requests).toHaveLength(0);
    const other = { ...EXPECTED, model: "other-model" };
    expect(await search.sync(own.embedder, other, { forSearch: true })).toEqual(
      err(INDEX_MISMATCH),
    );
    go();
    expect(unwrap(await syncing)).toBe(TEXTS.length);
    // With the ingest over, the next search syncs again.
    expect(unwrap(await search.sync(own.embedder, EXPECTED, { forSearch: true }))).toBe(0);
    expect(unwrap(await search.search(QUERY, { expected: EXPECTED }))).toHaveLength(100);
    expect(search.size).toBe(TEXTS.length);
  });

  test("a rebuild with another model of the same size is noticed by the search", async () => {
    const { store, session } = await engagement(TEXTS);
    const { embedder } = wordEmbedder();
    const search = unwrap(await openVectorIndex(store, session));
    unwrap(await search.sync(embedder, EXPECTED, { forSearch: true }));
    const other = { ...EXPECTED, model: ModelName.parse("other-model") };
    const rebuild = unwrap(await openVectorIndex(store, session));
    unwrap(await rebuild.sync(embedder, other, { fromEmpty: true }));
    expect(await search.search(QUERY, { expected: EXPECTED })).toEqual(err(INDEX_MISMATCH));
  });

  test("a rebuild that emptied the index and then failed is noticed by the search", async () => {
    const { store, session } = await engagement(TEXTS);
    const { embedder } = wordEmbedder();
    const search = unwrap(await openVectorIndex(store, session));
    unwrap(await search.sync(embedder, EXPECTED, { forSearch: true }));
    const rebuild = unwrap(await openVectorIndex(store, session));
    const down = err(aaError("INTERNAL_MODEL_UNAVAILABLE", "synthetic"));
    const failing = { embed: async () => down };
    expect(await rebuild.sync(failing, EXPECTED, { fromEmpty: true })).toEqual(down);
    expect(await search.search(QUERY, { expected: EXPECTED })).toEqual(err(INDEX_UPDATING));
    // The next search embeds what is missing, and may then use the index.
    expect(unwrap(await search.sync(embedder, EXPECTED, { forSearch: true }))).toBe(TEXTS.length);
    expect(unwrap(await search.search(QUERY, { expected: EXPECTED }))).toHaveLength(100);
  });

  test("stopping a sync cancels the embedding call in hand and keeps what was stored", async () => {
    const { store, session } = await engagement(TEXTS);
    const base = wordEmbedder();
    const stop = new AbortController();
    const embedder: Embedder = {
      async embed(request) {
        if (base.requests.length === 0) return base.embedder.embed(request);
        // A call the stop does not reach would never end.
        const cancelled = Promise.withResolvers<void>();
        request.signal?.addEventListener("abort", () => cancelled.resolve());
        stop.abort();
        await cancelled.promise;
        return err(aaError("USER_CANCELLED", "synthetic"));
      },
    };
    const index = unwrap(await openVectorIndex(store, session));
    const synced = await index.sync(embedder, EXPECTED, { signal: stop.signal });
    expect(unwrap(synced)).toBe(MAX_EMBED_TEXTS);
    expect(index.size).toBe(MAX_EMBED_TEXTS);
  });

  /** Three full batches at once, in whatever order they reach the model: the first ends as `first` once stopped, the others have finished. */
  async function stoppedWave(first: AaErrorCode, last?: AaErrorCode) {
    const texts = Array.from({ length: 3 * MAX_EMBED_TEXTS }, (_, n) => `Synthetic chunk ${n}.`);
    const { store, session } = await engagement(texts);
    const base = wordEmbedder();
    const stop = new AbortController();
    let calls = 0;
    const embedder: Embedder = {
      async embed(request) {
        calls += 1;
        const call = calls;
        if (call === 1) {
          const aborted = Promise.withResolvers<void>();
          request.signal?.addEventListener("abort", () => aborted.resolve());
          await aborted.promise;
          return err(aaError(first, "synthetic"));
        }
        if (call === 3) setTimeout(() => stop.abort(), 5);
        if (call === 3 && last !== undefined) return err(aaError(last, "synthetic"));
        return base.embedder.embed(request);
      },
    };
    const index = unwrap(await openVectorIndex(store, session));
    const synced = await index.sync(embedder, EXPECTED, { parallel: 3, signal: stop.signal });
    return { index, synced };
  }

  test("a stop stores the batches that had finished, and the next sync fills the gap", async () => {
    const { index, synced } = await stoppedWave("USER_CANCELLED");
    expect(unwrap(synced)).toBe(2 * MAX_EMBED_TEXTS);
    expect(unwrap(await index.sync(wordEmbedder().embedder, EXPECTED))).toBe(MAX_EMBED_TEXTS);
    expect(index.size).toBe(3 * MAX_EMBED_TEXTS);
  });

  test.each([
    ["SECURITY_REFUSED", undefined],
    ["USER_CANCELLED", "SECURITY_REFUSED"],
    ["INTERNAL_MODEL_UNAVAILABLE", "SECURITY_REFUSED"],
    ["SECURITY_REFUSED", "INTERNAL_MODEL_UNAVAILABLE"],
  ] as const)("no stop or other error hides a security refusal (%s, %s)", async (first, last) => {
    const { synced } = await stoppedWave(first, last);
    expect(synced.ok ? null : synced.error.code).toBe("SECURITY_REFUSED");
  });

  test("a call its own client cancelled ends the sync, and the index is not taken as whole", async () => {
    const { store, session } = await engagement(TEXTS);
    const base = wordEmbedder();
    let calls = 0;
    const embedder: Embedder = {
      async embed(request) {
        calls += 1;
        if (calls > 1) return err(aaError("USER_CANCELLED", "synthetic"));
        return base.embedder.embed(request);
      },
    };
    const index = unwrap(await openVectorIndex(store, session));
    expect(unwrap(await index.sync(embedder, EXPECTED))).toBe(MAX_EMBED_TEXTS);
    expect(calls).toBe(2);
    expect(unwrap(await index.sync(base.embedder, EXPECTED))).toBe(TEXTS.length - MAX_EMBED_TEXTS);
  });

  test("a sync stopped while it waits for another ends at once", async () => {
    const { store, session } = await engagement(TEXTS);
    const { embedder, held, go } = heldEmbedder();
    const first = unwrap(await openVectorIndex(store, session));
    const second = unwrap(await openVectorIndex(store, session));
    const syncing = first.sync(embedder, EXPECTED);
    await held;
    const stop = new AbortController();
    const waiting = second.sync(embedder, EXPECTED, { signal: stop.signal });
    stop.abort();
    expect(unwrap(await waiting)).toBe(0);
    go();
    expect(unwrap(await syncing)).toBe(TEXTS.length);
  });

  test("beside a rebuild to another size, a search never reads a mix of the two", async () => {
    const { store, session } = await engagement(TEXTS);
    const search = unwrap(await openVectorIndex(store, session));
    unwrap(await search.sync(wordEmbedder().embedder, EXPECTED));
    const small = unwrap(headerFor("synthetic-embed", SERVER_MODEL, 32));
    const rebuild = unwrap(await openVectorIndex(store, session));
    const rebuilding = rebuild.sync(wordEmbedder(32).embedder, small, { fromEmpty: true });
    let done = false;
    const finished = rebuilding.then(() => {
      done = true;
    });
    while (!done) {
      const found = await search.search(QUERY);
      expect(found.ok || found.error === INDEX_MISMATCH).toBe(true);
      await Bun.sleep(0);
    }
    await finished;
    expect(unwrap(await rebuilding)).toBe(TEXTS.length);
    expect(unwrap(await search.search(wordVector(TEXTS[3] as string, 32)))).toHaveLength(100);
  });

  test("a search beside a sync that locks the session midway fails as locked", async () => {
    const { store, session } = await engagement(TEXTS);
    const index = unwrap(await openVectorIndex(store, session));
    const { embedder, held, go } = heldEmbedder();
    const syncing = index.sync(embedder, EXPECTED);
    await held;
    session.lock();
    const search = await index.search(QUERY);
    expect(search.ok ? null : search.error.code).toBe("USER_ENGAGEMENT_LOCKED");
    go();
    expect((await syncing).ok).toBe(false);
    expect(index.size).toBe(0);
  });
});

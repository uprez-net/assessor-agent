import { describe, expect, test } from "bun:test";
import { readdir, readFile } from "node:fs/promises";
import { join } from "node:path";
import { aaError, err, VECTOR_SHARD_CAPACITY } from "@aa/core";
import { CHUNKS_TABLE } from "@aa/store";
import { errorCode, scanForCanaries, unwrap } from "@aa/store/testing";
import { headerFor, INDEX_MISMATCH, openVectorIndex } from "#src/index.ts";
import { quantise } from "#src/quantise.ts";
import { engagement, SERVER_MODEL, wordEmbedder } from "./support.ts";

/** Synthetic evidence only (guardrail 6); the canary word must never reach the disk in clear. */
const CANARY = "Canaryv7q2vectorword";
const TEXTS = [
  "Multi-factor authentication is enforced for privileged users.",
  "Applications are patched within two weeks of release.",
  `The ${CANARY} firewall rule blocks inbound traffic.`,
  "Backups are tested quarterly and stored offline.",
];
const EXPECTED = unwrap(headerFor("synthetic-embed", SERVER_MODEL, 64));

describe("the vector index", () => {
  test("embeds every chunk once, in batches, and finds the nearest chunk", async () => {
    const { store, session, chunks } = await engagement(TEXTS);
    const { embedder, requests } = wordEmbedder();
    const index = unwrap(await openVectorIndex(store, session));
    expect(index.header).toBeNull();
    expect(unwrap(await index.sync(embedder, EXPECTED))).toBe(4);
    expect(index.header).toEqual(EXPECTED);
    expect(index.size).toBe(4);
    expect(requests.flatMap((request) => request.context?.chunkIds ?? []).sort()).toEqual(
      chunks.map((chunk) => chunk.id).sort(),
    );
    // Nothing left to embed.
    expect(unwrap(await index.sync(embedder, EXPECTED))).toBe(0);
    const query = unwrap(await embedder.embed({ texts: ["patched within two weeks"] }));
    const hits = unwrap(await index.search(query.vectors[0] as Float32Array, { limit: 2 }));
    expect(hits[0]?.chunkId).toBe(chunks[1]?.id);
    expect(hits).toHaveLength(2);
    expect(hits[0]?.score ?? 0).toBeGreaterThan(hits[1]?.score ?? 0);
  });

  test("keeps its vectors and header across a reopen, sealed on disk", async () => {
    const { store, session, chunks, root } = await engagement(TEXTS);
    const { embedder } = wordEmbedder();
    unwrap(await unwrap(await openVectorIndex(store, session)).sync(embedder, EXPECTED));
    const again = unwrap(await openVectorIndex(store, session));
    expect(again.header).toEqual(EXPECTED);
    expect(again.size).toBe(4);
    const query = unwrap(await embedder.embed({ texts: ["backups tested quarterly"] }));
    const [best] = unwrap(await again.search(query.vectors[0] as Float32Array));
    expect(best?.chunkId).toBe(chunks[3]?.id);
    unwrap(store.checkpoint());
    // Neither the canary nor any chunk's int8 vector is on disk in clear.
    expect((await scanForCanaries(root, [CANARY])).hits).toEqual([]);
    const stored = await Promise.all(
      (await readdir(root, { recursive: true, withFileTypes: true }))
        .filter((entry) => entry.isFile())
        .map((entry) => readFile(join(entry.parentPath, entry.name))),
    );
    const replies = unwrap(await embedder.embed({ texts: TEXTS }));
    for (const vector of replies.vectors) {
      const plain = Buffer.from(quantise(vector, 64).buffer);
      expect(stored.some((bytes) => bytes.includes(plain))).toBe(false);
    }
  });

  test("refuses another model, server model or size, and a rebuild starts again", async () => {
    const { store, session } = await engagement(TEXTS);
    const index = unwrap(await openVectorIndex(store, session));
    unwrap(await index.sync(wordEmbedder().embedder, EXPECTED));
    const others = [
      { ...EXPECTED, model: "other-model" },
      { ...EXPECTED, serverModel: "other-server-model" },
      unwrap(headerFor("synthetic-embed", SERVER_MODEL, 32)),
    ];
    for (const other of others) {
      expect(await index.sync(wordEmbedder().embedder, other)).toEqual(err(INDEX_MISMATCH));
    }
    expect(errorCode(await index.search(new Float32Array(32)))).toBe("USER_CONFLICT");
    const small = unwrap(headerFor("synthetic-embed", SERVER_MODEL, 32));
    const down = err(aaError("INTERNAL_MODEL_UNAVAILABLE", "synthetic"));
    const failing = { embed: async () => down };
    expect(await index.sync(failing, small, { fromEmpty: true })).toEqual(down);
    expect(index.header).toBeNull();
    expect(index.size).toBe(0);
    expect(unwrap(await index.sync(wordEmbedder(32).embedder, small))).toBe(4);
    expect(unwrap(await openVectorIndex(store, session)).header).toEqual(small);
  });

  test("a reply from another server model is refused and nothing is stored", async () => {
    const { store, session } = await engagement(TEXTS);
    const index = unwrap(await openVectorIndex(store, session));
    const swapped = wordEmbedder(64, "swapped-model");
    expect(await index.sync(swapped.embedder, EXPECTED)).toEqual(err(INDEX_MISMATCH));
    expect(index.size).toBe(0);
    expect(unwrap(await openVectorIndex(store, session)).header).toBeNull();
  });

  test("an embedding failure stops the sync; what was stored stays", async () => {
    const { store, session } = await engagement(TEXTS);
    const index = unwrap(await openVectorIndex(store, session));
    const down = aaError("INTERNAL_MODEL_UNAVAILABLE", "synthetic");
    const failing = { embed: async () => err(down) };
    expect(await index.sync(failing, EXPECTED)).toEqual(err(down));
    expect(index.size).toBe(0);
  });

  test("skips a deleted chunk's vector", async () => {
    const { store, session, chunks } = await engagement(TEXTS);
    const { embedder } = wordEmbedder();
    const index = unwrap(await openVectorIndex(store, session));
    unwrap(await index.sync(embedder, EXPECTED));
    expect(unwrap(store.remove(CHUNKS_TABLE, chunks[1]?.id ?? ""))).toBe(true);
    const query = unwrap(await embedder.embed({ texts: [TEXTS[1] as string] }));
    const hits = unwrap(await index.search(query.vectors[0] as Float32Array));
    expect(hits.map((hit) => hit.chunkId)).not.toContain(chunks[1]?.id);
    expect(hits).toHaveLength(3);
  });

  test("fills a shard, then starts the next", async () => {
    const texts = Array.from(
      { length: VECTOR_SHARD_CAPACITY + 70 },
      (_, i) => `synthetic control statement ${i} word${i % 97} term${i % 13}`,
    );
    const { store, session, chunks } = await engagement(texts);
    const { embedder, requests } = wordEmbedder();
    const index = unwrap(await openVectorIndex(store, session));
    expect(unwrap(await index.sync(embedder, EXPECTED))).toBe(texts.length);
    expect(requests.every((request) => request.texts.length <= 64)).toBe(true);
    const reopened = unwrap(await openVectorIndex(store, session));
    expect(reopened.size).toBe(texts.length);
    const last = texts.length - 1;
    const query = unwrap(await embedder.embed({ texts: [texts[last] as string] }));
    const [best] = unwrap(await reopened.search(query.vectors[0] as Float32Array, { limit: 1 }));
    expect(best?.chunkId).toBe(chunks[last]?.id);
  }, 60_000);

  test("refuses search options out of range, and the store refuses once locked", async () => {
    const { store, session } = await engagement(TEXTS);
    const index = unwrap(await openVectorIndex(store, session));
    unwrap(await index.sync(wordEmbedder().embedder, EXPECTED));
    const query = new Float32Array(64).fill(1);
    for (const options of [{ limit: 0 }, { candidates: 10, limit: 11 }, { limit: 1.5 }]) {
      expect(errorCode(await index.search(query, options))).toBe("USER_INVALID_ARGUMENT");
    }
    expect(index.size).toBe(TEXTS.length);
    session.lock();
    expect(errorCode(await index.search(query))).toBe("USER_ENGAGEMENT_LOCKED");
    expect(errorCode(await index.sync(wordEmbedder().embedder, EXPECTED))).toBe(
      "USER_ENGAGEMENT_LOCKED",
    );
    // The decrypted sign codes are zeroised and dropped with the key (#93).
    expect(index.size).toBe(0);
  });
});

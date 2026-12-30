import { describe, expect, test } from "bun:test";
import {
  aaError,
  type Chunk,
  EMBEDDING_PROFILES,
  type Embedder,
  embeddingProfileFor,
  err,
  ModelName,
} from "@aa/core";
import { CHUNK_CONTEXTS_TABLE, CHUNKS_TABLE, EVIDENCE_FILES_TABLE, tableRecord } from "@aa/store";
import { chunkRecord, errorCode, evidenceRecord, unwrap } from "@aa/store/testing";
import { engagement, wordEmbedder } from "@aa/vector/testing";
import { evidenceSearch } from "#src/evidence.ts";
import { hybridSearch } from "#src/hybrid.ts";
import { openKeywordIndex } from "#src/keyword-index.ts";
import { parseQuery } from "#src/query.ts";
import {
  prepareVectorLeg,
  type ReadyVectorLeg,
  rebuildVectorIndex,
  syncVectorIndex,
} from "#src/vector-leg.ts";

/** Synthetic evidence only (guardrail 6). */
const TEXTS = [
  "Multi-factor authentication is enforced for privileged users.",
  "Applications are patched within two weeks of release.",
  "The firewall rule blocks inbound traffic from the internet.",
  "Backups are tested quarterly and stored offline.",
];
const MODEL = ModelName.parse("synthetic-embed");

async function ready(texts = TEXTS) {
  const e = await engagement(texts);
  const keyword = unwrap(await openKeywordIndex(e.store, e.session));
  unwrap(await keyword.sync());
  const { embedder, requests } = wordEmbedder();
  return { ...e, keyword, embedder, requests };
}

async function leg(e: Awaited<ReturnType<typeof ready>>, query: string, embedder?: Embedder) {
  return unwrap(await prepareVectorLeg(e.store, e.session, embedder ?? e.embedder, MODEL, query));
}

const position = (e: Awaited<ReturnType<typeof ready>>, chunkId: string) =>
  e.chunks.findIndex((chunk) => chunk.id === chunkId);

test.each([false, true])("identifier-first retrieval with hybrid=%s", async (hybrid) => {
  const wanted = [
    "Action tracker A-1126-02: restore completed.",
    "Committee minutes: reviewed A-1126-02 and noted EX-522 remains open.",
    "Exception register EX-522: due Friday.",
    "Control ISM-0041 was discussed on Friday.",
  ];
  const fragments = Array.from(
    { length: 24 },
    (_, n) => `Status action tracker 02 status action tracker 1126 tracker status 02 02 case ${n}.`,
  );
  const e = await ready([...fragments, ...wanted]);
  const search = evidenceSearch(
    e.store,
    e.session,
    e.keyword,
    hybrid ? { embedder: e.embedder, model: MODEL } : null,
  );
  const exact = { prioritizeIdentifiers: true } as const;
  const generic = "status action tracker status action tracker";
  const single = unwrap(await search(`${generic} A-1126-02?`, 8, exact));
  expect(
    single
      .slice(0, 2)
      .map(({ chunk }) => chunk.text)
      .sort(),
  ).toEqual(wanted.slice(0, 2).sort());
  const several = unwrap(await search(`${generic} A-1126-02 EX-522 and ISM 0041?`, 8, exact));
  expect(
    several
      .slice(0, 4)
      .map(({ chunk }) => chunk.text)
      .sort(),
  ).toEqual([...wanted].sort());
  expect(new Set(several.map(({ chunk }) => chunk.id)).size).toBe(8);
  expect(unwrap(await search(generic, 8, exact))).toEqual(unwrap(await search(generic, 8)));
  expect(e.requests.length > 0).toBe(hybrid);
});

describe("the vector leg", () => {
  test("embeds the query with the instruction, then every new chunk, once", async () => {
    const e = await ready();
    const first = await leg(e, "backups offline");
    expect(first).toMatchObject({ ready: true, embedded: TEXTS.length });
    // A model of no known family takes no prefix (decision 0011).
    expect(e.requests[0]?.texts).toEqual(["backups offline"]);
    expect(e.requests[0]?.context).toBeUndefined();
    expect(await leg(e, "backups offline")).toMatchObject({ ready: true, embedded: 0 });
  });

  test.each([
    ["qwen3-embedding-0.6b", EMBEDDING_PROFILES["qwen3-embedding"].queryPrefix, ""],
    ["nomic-embed-text", "search_query: ", "search_document: "],
    ["openai/text-embedding-3-small", "", ""],
  ])(
    "%s: its profile's prefixes go on the query and on each chunk",
    async (name, query, document) => {
      const e = await ready();
      const model = ModelName.parse(name);
      const built = unwrap(
        await prepareVectorLeg(e.store, e.session, e.embedder, model, "backups"),
      );
      expect(built).toMatchObject({ ready: true, embedded: TEXTS.length });
      expect(e.requests[0]?.texts).toEqual([`${query}backups`]);
      expect(e.requests[1]?.texts).toEqual(TEXTS.map((text) => `${document}${text}`));
      const header = (built as ReadyVectorLeg).index.header;
      expect(header).toMatchObject({ model: name, profile: embeddingProfileFor(name).id });
      // The same index under another model's profile is refused until a rebuild.
      const other = unwrap(
        await prepareVectorLeg(e.store, e.session, e.embedder, MODEL, "backups"),
      );
      expect(other).toMatchObject({ ready: false, reason: "index_mismatch" });
    },
  );

  test("runs keyword-only when the model is unavailable, and fails on anything else", async () => {
    const e = await ready();
    const down = { embed: async () => err(aaError("INTERNAL_MODEL_UNAVAILABLE", "synthetic")) };
    expect(await leg(e, "backups", down)).toEqual({
      ready: false,
      reason: "model_unavailable",
      embedded: 0,
    });
    const notServed = { embed: async () => err(aaError("USER_NOT_FOUND", "synthetic")) };
    expect(await leg(e, "backups", notServed)).toMatchObject({ reason: "model_unavailable" });
    const refused = aaError("SECURITY_HOSTED_PROVIDER_REFUSED", "synthetic");
    const result = await prepareVectorLeg(
      e.store,
      e.session,
      { embed: async () => err(refused) },
      MODEL,
      "x",
    );
    expect(errorCode(result)).toBe("SECURITY_HOSTED_PROVIDER_REFUSED");
  });

  test("counts the chunks embedded before the model failed part way", async () => {
    const texts = Array.from({ length: 70 }, (_, i) => `Synthetic evidence chunk number ${i}.`);
    const e = await ready(texts);
    let calls = 0;
    const flaky: Embedder = {
      async embed(request) {
        calls += 1;
        if (calls > 2) return err(aaError("INTERNAL_MODEL_UNAVAILABLE", "synthetic"));
        return e.embedder.embed(request);
      },
    };
    // The query, then one batch of 64, then the model goes away.
    expect(await leg(e, "evidence", flaky)).toEqual({
      ready: false,
      reason: "model_unavailable",
      embedded: 64,
    });
    expect(await leg(e, "evidence")).toMatchObject({ ready: true, embedded: 6 });
  });

  test("runs keyword-only when the index was built with another model", async () => {
    const e = await ready();
    await leg(e, "backups");
    const other = unwrap(
      await prepareVectorLeg(e.store, e.session, e.embedder, ModelName.parse("other"), "backups"),
    );
    expect(other).toEqual({ ready: false, reason: "index_mismatch", embedded: 0 });
    const resized = await leg(e, "backups", wordEmbedder(32).embedder);
    expect(resized).toMatchObject({ ready: false, reason: "index_mismatch" });
  });
});

describe("hybrid search", () => {
  test("finds what the keyword leg misses, with the query's words marked", async () => {
    const e = await ready();
    const query = unwrap(parseQuery("backups tested offline weekly"));
    expect(unwrap(await e.keyword.search(query))).toEqual([]);
    const vector = (await leg(e, "backups tested offline weekly")) as ReadyVectorLeg;
    const hits = unwrap(await hybridSearch(e.store, e.keyword, vector, query, { limit: 2 }));
    expect(position(e, hits[0]?.chunk.id ?? "")).toBe(3);
    const text = hits[0]?.chunk.text ?? "";
    expect(hits[0]?.spans.map((span) => text.slice(span.start, span.end))).toEqual([
      "Backups",
      "tested",
      "offline",
    ]);
    expect(hits.length).toBeLessThanOrEqual(2);
  });

  test("ranks a chunk both legs found above one only one leg found", async () => {
    const e = await ready();
    const query = unwrap(parseQuery("firewall inbound"));
    const vector = (await leg(e, "firewall inbound")) as ReadyVectorLeg;
    const hits = unwrap(await hybridSearch(e.store, e.keyword, vector, query, { match: "any" }));
    expect(position(e, hits[0]?.chunk.id ?? "")).toBe(2);
    expect(hits[0]?.score).toBeCloseTo(2 / 61, 12);
    expect(hits.slice(1).every((hit) => hit.score < (hits[0]?.score ?? 0))).toBe(true);
  });

  test("weighs quoted email text before taking the top hits (#271)", async () => {
    const e = await ready([
      "> Backup server backup server backup server.",
      "The backup server logs for the quarterly restore review are attached as evidence by the operations team.",
      ...TEXTS,
    ]);
    const [quoted, own] = e.chunks as [Chunk, Chunk];
    unwrap(
      await e.store.insertAll([
        tableRecord(CHUNK_CONTEXTS_TABLE, { id: quoted.id, context: "", quoted: true }),
      ]),
    );
    const query = unwrap(parseQuery("backup server"));
    const vector = (await leg(e, "backup server")) as ReadyVectorLeg;
    const hits = unwrap(await hybridSearch(e.store, e.keyword, vector, query, { limit: 1 }));
    expect(hits.map((hit) => hit.chunk.id)).toEqual([own.id]);
  });

  test("keeps to the files asked for, and refuses a bad limit", async () => {
    const e = await ready();
    const other = evidenceRecord("registers/other.xlsx");
    const extra = chunkRecord(other.id, "Backups of the register are tested offline.");
    unwrap(
      await e.store.insertAll([
        tableRecord(EVIDENCE_FILES_TABLE, other),
        tableRecord(CHUNKS_TABLE, extra),
      ]),
    );
    unwrap(await e.keyword.sync());
    const query = unwrap(parseQuery("backups offline"));
    const vector = (await leg(e, "backups offline")) as ReadyVectorLeg;
    const kept = unwrap(
      await hybridSearch(e.store, e.keyword, vector, query, { fileIds: [other.id] }),
    );
    expect(kept.map((hit) => hit.chunk.id)).toEqual([extra.id]);
    for (const limit of [0, 101]) {
      const refused = await hybridSearch(e.store, e.keyword, vector, query, { limit });
      expect(errorCode(refused)).toBe("USER_INVALID_ARGUMENT");
    }
  });
});

describe("hybrid search with a file filter", () => {
  test("filters the vector leg before fusion, so the files asked for still fill the limit", async () => {
    // 120 chunks of one file sit nearer the query than any chunk of the other file.
    const decoys = Array.from({ length: 120 }, (_, i) => `Backups offline copy ${i}.`);
    const e = await ready(decoys);
    const other = evidenceRecord("registers/vault.xlsx");
    const wanted = ["Backups sit in the vault.", "Backups rotate monthly.", "Backups are signed."];
    const rows = wanted.map((text) => chunkRecord(other.id, text));
    unwrap(
      await e.store.insertAll([
        tableRecord(EVIDENCE_FILES_TABLE, other),
        ...rows.map((row) => tableRecord(CHUNKS_TABLE, row)),
      ]),
    );
    unwrap(await e.keyword.sync());
    const query = unwrap(parseQuery("backups offline"));
    const vector = (await leg(e, "backups offline")) as ReadyVectorLeg;
    // The keyword leg finds none of them (no "offline"); the vector leg alone does.
    expect(unwrap(await e.keyword.search(query, { fileIds: [other.id] }))).toEqual([]);
    const kept = unwrap(
      await hybridSearch(e.store, e.keyword, vector, query, { fileIds: [other.id], limit: 3 }),
    );
    expect(kept.map((hit) => hit.chunk.id).sort()).toEqual(rows.map((row) => row.id).sort());
  });
});

describe("a stop during the ingest's first model call", () => {
  test.each([
    ["USER_CANCELLED", null],
    ["SECURITY_REFUSED", "SECURITY_REFUSED"],
  ] as const)("%s gives the error %p", async (code, expected) => {
    const e = await ready();
    const stop = new AbortController();
    const embedder: Embedder = {
      embed: async () => {
        stop.abort();
        return err(aaError(code, "synthetic"));
      },
    };
    const options = { signal: stop.signal };
    const synced = await syncVectorIndex(e.store, e.session, embedder, MODEL, options);
    expect(synced.ok ? null : synced.error.code).toBe(expected);
    if (synced.ok) expect(synced.value).toEqual({ embedded: 0 });
  });
});

describe("rebuilding the vector index", () => {
  test("embeds every chunk again under the model's new header", async () => {
    const e = await ready();
    await leg(e, "backups");
    const resized = wordEmbedder(32).embedder;
    expect(await leg(e, "backups", resized)).toMatchObject({ reason: "index_mismatch" });
    expect(unwrap(await rebuildVectorIndex(e.store, e.session, resized, MODEL))).toBe(TEXTS.length);
    expect(await leg(e, "backups", resized)).toMatchObject({ ready: true, embedded: 0 });
  });

  test("leaves the index as it was when the model cannot be reached", async () => {
    const e = await ready();
    await leg(e, "backups");
    const down = { embed: async () => err(aaError("INTERNAL_MODEL_UNAVAILABLE", "synthetic")) };
    const failed = await rebuildVectorIndex(e.store, e.session, down, MODEL);
    expect(errorCode(failed)).toBe("INTERNAL_MODEL_UNAVAILABLE");
    expect(await leg(e, "backups")).toMatchObject({ ready: true, embedded: 0 });
  });

  test("a stop keeps the index as it was before it is emptied, and what was embedded after", async () => {
    const texts = Array.from({ length: 70 }, (_, i) => `Synthetic evidence chunk number ${i}.`);
    const e = await ready(texts);
    await leg(e, "evidence");
    /** Stops the rebuild at embedding call `at` (the probe is the first), cancelling it or not. */
    const stoppedAt = (at: number, answered = false) => {
      const stop = new AbortController();
      let calls = 0;
      const embedder: Embedder = {
        async embed(request) {
          calls += 1;
          if (calls < at) return e.embedder.embed(request);
          stop.abort();
          return answered ? e.embedder.embed(request) : err(aaError("USER_CANCELLED", "synthetic"));
        },
      };
      return rebuildVectorIndex(e.store, e.session, embedder, MODEL, { signal: stop.signal });
    };
    expect(errorCode(await stoppedAt(1))).toBe("USER_CANCELLED");
    // Stopped as the probe's answer came in: the index is not emptied for nothing.
    expect(errorCode(await stoppedAt(1, true))).toBe("USER_CANCELLED");
    expect(await leg(e, "evidence")).toMatchObject({ ready: true, embedded: 0 });
    expect(unwrap(await stoppedAt(3))).toBe(64);
    expect(await leg(e, "evidence")).toMatchObject({ ready: true, embedded: 6 });
  });

  test("says the index is partial, with the count, when the model fails part way", async () => {
    const texts = Array.from({ length: 70 }, (_, i) => `Synthetic evidence chunk number ${i}.`);
    const e = await ready(texts);
    let calls = 0;
    const flaky: Embedder = {
      async embed(request) {
        calls += 1;
        if (calls > 2) return err(aaError("INTERNAL_MODEL_UNAVAILABLE", "synthetic outage"));
        return e.embedder.embed(request);
      },
    };
    const failed = await rebuildVectorIndex(e.store, e.session, flaky, MODEL);
    expect(errorCode(failed)).toBe("INTERNAL_MODEL_UNAVAILABLE");
    if (failed.ok) throw new Error("the rebuild should have failed");
    expect(failed.error.message).toContain("synthetic outage");
    expect(failed.error.message).toContain("after embedding 64 chunks");
    expect(failed.error.message).toContain("partial");
    // The next search embeds the rest.
    expect(await leg(e, "evidence")).toMatchObject({ ready: true, embedded: 6 });
  });
});

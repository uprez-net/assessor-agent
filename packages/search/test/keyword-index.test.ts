import { describe, expect, test } from "bun:test";
import type { Chunk, EvidenceFile, SearchBackend } from "@aa/core";
import type { EngagementSession } from "@aa/crypto";
import {
  CHUNKS_TABLE,
  type EngagementStore,
  EVIDENCE_FILES_TABLE,
  openStore,
  tableRecord,
} from "@aa/store";
import {
  chunkRecord,
  errorCode,
  evidenceRecord,
  newSession,
  scanForCanaries,
  tempDataRoot,
  unwrap,
} from "@aa/store/testing";
import { type KeywordIndex, openKeywordIndex } from "#src/keyword-index.ts";
import { parseQuery } from "#src/query.ts";

/** Synthetic evidence only (guardrail 6); the canary word must never reach the disk in clear. */
const CANARY = "Canaryzq7xw4firewallword";
const TEXTS = [
  "Multi-factor authentication (MFA) is enforced for privileged users, per ISM-1173.",
  "Applications are patched within two weeks. Internet-facing services use TLS 1.3.",
  `Weeks two of the change window. The ${CANARY} rule blocks inbound traffic; see the U.S. guidance.`,
  "Authentication factor review: multi users of MFA. Essential Eight maturity level two.",
];

interface Engagement {
  readonly session: EngagementSession;
  readonly store: EngagementStore;
  readonly index: KeywordIndex;
  readonly files: EvidenceFile[];
  readonly chunks: Chunk[];
  readonly root: string;
}

async function engagement(backend?: SearchBackend): Promise<Engagement> {
  const session = await newSession();
  const root = await tempDataRoot();
  const store = unwrap(await openStore(root, session, { searchBackend: backend }));
  const files = [
    evidenceRecord("policies/patching.docx"),
    evidenceRecord("registers/firewall.xlsx"),
  ];
  const chunks = TEXTS.map((text, i) =>
    chunkRecord((files[i < 2 ? 0 : 1] as EvidenceFile).id, text),
  );
  unwrap(
    await store.insertAll([
      ...files.map((file) => tableRecord(EVIDENCE_FILES_TABLE, file)),
      ...chunks.map((chunk) => tableRecord(CHUNKS_TABLE, chunk)),
    ]),
  );
  const index = unwrap(await openKeywordIndex(store, session));
  return { session, store, index, files, chunks, root };
}

/** The positions in TEXTS of the hits for `input`, best first. */
async function found(e: Engagement, input: string, match: "all" | "any" = "all") {
  const hits = unwrap(await e.index.search(unwrap(parseQuery(input)), { match }));
  return hits.map((hit) => e.chunks.findIndex((chunk) => chunk.id === hit.chunk.id));
}

for (const backend of ["fts5", "postings"] as const) {
  describe(`keyword search (${backend})`, () => {
    test("indexes new chunks once, in batches, and then has nothing left to index", async () => {
      const e = await engagement(backend);
      expect(e.index.backend).toBe(backend);
      expect(unwrap(await e.index.sync({ batchSize: 3 }))).toBe(TEXTS.length);
      expect(unwrap(await e.index.sync())).toBe(0);
      const more = chunkRecord((e.files[0] as EvidenceFile).id, "A later chunk about ISM-0421.");
      unwrap(await e.store.insert(CHUNKS_TABLE, more));
      expect(unwrap(await e.index.sync())).toBe(1);
      expect(unwrap(await e.index.search(unwrap(parseQuery("ism-0421"))))).toHaveLength(1);
      unwrap(await e.store.close());
    });

    test("finds ISM ids, acronyms, version numbers and phrases, with their spans", async () => {
      const e = await engagement(backend);
      unwrap(await e.index.sync());
      expect(await found(e, "ISM-1173")).toEqual([0]);
      expect(await found(e, "mfa")).toEqual(expect.arrayContaining([0, 3]));
      expect(await found(e, "US")).toEqual([2]);
      expect(await found(e, "tls v1.3")).toEqual([1]);
      // A phrase matches only where its words are together, in order.
      expect(await found(e, "multi-factor")).toEqual([0]);
      expect(await found(e, '"two weeks"')).toEqual([1]);
      expect(await found(e, "two weeks")).toEqual(expect.arrayContaining([1, 2]));
      expect(await found(e, '"weeks two"')).toEqual([2]);
      expect(await found(e, "firewall-rule")).toEqual([]);
      const [hit] = unwrap(await e.index.search(unwrap(parseQuery('"multi factor" ISM-1173'))));
      const text = hit?.chunk.text ?? "";
      expect(hit?.spans.map((span) => text.slice(span.start, span.end))).toEqual([
        "Multi-factor",
        "ISM-1173",
      ]);
      expect(hit?.score).toBeGreaterThan(0);
      unwrap(await e.store.close());
    });

    test("takes any word with `any`, limits hits, and keeps to the files asked for", async () => {
      const e = await engagement(backend);
      unwrap(await e.index.sync());
      expect((await found(e, "tls eight", "any")).sort()).toEqual([1, 3]);
      expect(await found(e, "tls eight")).toEqual([]);
      const query = unwrap(parseQuery("mfa"));
      expect(unwrap(await e.index.search(query, { limit: 1 }))).toHaveLength(1);
      const fileIds = [(e.files[1] as EvidenceFile).id];
      const kept = unwrap(await e.index.search(query, { fileIds }));
      expect(kept.map((hit) => hit.chunk.id)).toEqual([(e.chunks[3] as Chunk).id]);
      for (const limit of [0, 101, 1.5]) {
        expect(errorCode(await e.index.search(query, { limit }))).toBe("USER_INVALID_ARGUMENT");
      }
      expect(errorCode(await e.index.sync({ batchSize: 0 }))).toBe("USER_INVALID_ARGUMENT");
      unwrap(await e.store.close());
    });

    test("leaves no form of the evidence text anywhere in the engagement folder", async () => {
      const e = await engagement(backend);
      unwrap(await e.index.sync());
      expect(await found(e, CANARY)).toEqual([2]);
      unwrap(await e.store.close());
      const scan = await scanForCanaries(e.root, [CANARY, CANARY.toLowerCase()]);
      expect(scan.files.some((file) => file.endsWith("db.sqlite"))).toBe(true);
      expect(scan.hits).toEqual([]);
    });
  });
}

describe("the keyword index", () => {
  test("syncs at once, from two indexes on one store, index each chunk once (#302)", async () => {
    const e = await engagement();
    const other = unwrap(await openKeywordIndex(e.store, e.session));
    const counts = await Promise.all([e.index.sync({ batchSize: 1 }), other.sync()]);
    expect(counts.map(unwrap)).toEqual([TEXTS.length, 0]);
    const hits = unwrap(await other.search(unwrap(parseQuery("ISM-1173"))));
    expect(hits.map((hit) => hit.chunk.id)).toEqual([(e.chunks[0] as Chunk).id]);
    unwrap(await e.store.close());
  });

  test("refuses to open or search once the session is locked", async () => {
    const e = await engagement();
    unwrap(await e.index.sync());
    e.session.lock();
    expect(errorCode(await e.index.search(unwrap(parseQuery("mfa"))))).toBe(
      "USER_ENGAGEMENT_LOCKED",
    );
    expect(errorCode(await e.index.sync())).toBe("USER_ENGAGEMENT_LOCKED");
    expect(errorCode(await openKeywordIndex(e.store, e.session))).toBe("USER_ENGAGEMENT_LOCKED");
    await e.store.close();
  });

  test("indexes every chunk again when the engagement moves to the other backend", async () => {
    const e = await engagement("fts5");
    unwrap(await e.index.sync());
    unwrap(await e.store.close());
    const store = unwrap(await openStore(e.root, e.session, { searchBackend: "postings" }));
    const index = unwrap(await openKeywordIndex(store, e.session));
    expect(unwrap(await index.sync())).toBe(TEXTS.length);
    const hits = unwrap(await index.search(unwrap(parseQuery("ISM-1173"))));
    expect(hits.map((hit) => hit.chunk.id)).toEqual([(e.chunks[0] as Chunk).id]);
    unwrap(await store.close());
  });

  test("a phrase hit ranked below the first 1,000 candidates is still found", async () => {
    const e = await engagement();
    const file = (e.files[0] as EvidenceFile).id;
    // Every chunk holds the same words, so they tie on score and rank in index order: the one
    // chunk with the phrase in order comes last, after more candidates than one page of 1,000.
    const decoys = Array.from({ length: 1_050 }, (_, i) =>
      chunkRecord(file, `Weeks two of change window ${i}.`),
    );
    const target = chunkRecord(file, "Two weeks of change window 9999.");
    unwrap(await e.store.insertAll([...decoys, target].map((c) => tableRecord(CHUNKS_TABLE, c))));
    unwrap(await e.index.sync({ batchSize: 512 }));
    const hits = unwrap(await e.index.search(unwrap(parseQuery('"two weeks" change window'))));
    expect(hits.map((hit) => hit.chunk.id)).toContain(target.id);
    unwrap(await e.store.close());
  }, 60_000);
});

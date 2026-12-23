import { describe, expect, test } from "bun:test";
import {
  CHUNK_CONTEXTS_TABLE,
  CHUNKS_TABLE,
  EVIDENCE_FILES_TABLE,
  openStore,
  tableRecord,
} from "@aa/store";
import { chunkRecord, evidenceRecord, newSession, tempDataRoot, unwrap } from "@aa/store/testing";
import { QUOTED_WEIGHT, topSettled, withContexts } from "#src/contexts.ts";
import { openKeywordIndex } from "#src/keyword-index.ts";
import { parseQuery } from "#src/query.ts";

/**
 * Quoted email text ranks below a message's own (#271, audit I4): a reply that quotes the first
 * message must not outrank the first message on that message's own words.
 */
const QUOTE = "> The restore test passed on Monday for the backup server.";
const OWN = "The restore test passed on Monday. The backup server logs are attached as evidence.";

async function thread() {
  const session = await newSession();
  const store = unwrap(await openStore(await tempDataRoot(), session));
  const file = evidenceRecord("mail/thread.eml");
  const quoted = chunkRecord(file.id, QUOTE);
  const own = chunkRecord(file.id, OWN);
  unwrap(
    await store.insertAll([
      tableRecord(EVIDENCE_FILES_TABLE, file),
      tableRecord(CHUNKS_TABLE, quoted),
      tableRecord(CHUNKS_TABLE, own),
      tableRecord(CHUNK_CONTEXTS_TABLE, { id: quoted.id, context: "", quoted: true }),
    ]),
  );
  return { store, session, quoted, own };
}

describe("quoted email text", () => {
  test("keyword search ranks the message's own words above the same words quoted", async () => {
    const { store, session, own, quoted } = await thread();
    const index = unwrap(await openKeywordIndex(store, session));
    unwrap(await index.sync());
    const hits = unwrap(await index.search(unwrap(parseQuery("backup server")), { match: "all" }));
    expect(hits.map((hit) => hit.chunk.id)).toEqual([own.id, quoted.id]);
  });

  test("the quoted weight applies before the cut, so one hit is the message's own words", async () => {
    const { store, session, own } = await thread();
    const index = unwrap(await openKeywordIndex(store, session));
    unwrap(await index.sync());
    const query = unwrap(parseQuery("backup server"));
    const hits = unwrap(await index.search(query, { match: "all", limit: 1 }));
    expect(hits.map((hit) => hit.chunk.id)).toEqual([own.id]);
  });

  test("topSettled holds once the next raw score cannot pass the last kept weighted one", () => {
    expect(topSettled([3, 1.5], 2, 2)).toBe(false);
    expect(topSettled([3, 1.5], 3, 1)).toBe(false);
    expect(topSettled([3, 2, 1.5], 2, 2)).toBe(true);
  });

  test("withContexts scales a quoted hit's score and keeps the rest in their order", async () => {
    const { store, own, quoted } = await thread();
    const ranked = unwrap(
      await withContexts(store, [
        { chunk: quoted, score: 3 },
        { chunk: own, score: 2 },
      ]),
    );
    expect(ranked).toEqual([
      { chunk: own, score: 2 },
      { chunk: quoted, score: 3 * QUOTED_WEIGHT },
    ]);
    expect(unwrap(await withContexts(store, []))).toEqual([]);
  });
});

/**
 * Context headers (#272): the keyword index reads a chunk's header with its text, so a query for
 * a section's or a sheet's name finds rows that never repeat it; spans stay in the text.
 */
describe("context headers", () => {
  const ROW = "Owner: Ann | Status: Done";
  const CONTEXT = "File: registers/risk.xlsx | Sheet Risks · columns: Owner | Status";

  async function sheet() {
    const session = await newSession();
    const store = unwrap(await openStore(await tempDataRoot(), session));
    const file = evidenceRecord("registers/risk.xlsx");
    const row = chunkRecord(file.id, ROW);
    unwrap(
      await store.insertAll([
        tableRecord(EVIDENCE_FILES_TABLE, file),
        tableRecord(CHUNKS_TABLE, row),
        tableRecord(CHUNK_CONTEXTS_TABLE, { id: row.id, context: CONTEXT, quoted: false }),
      ]),
    );
    const index = unwrap(await openKeywordIndex(store, session));
    unwrap(await index.sync());
    return { store, index, row };
  }

  test("a query for words only in the header finds the chunk, with no span and the header attached", async () => {
    const { index, row } = await sheet();
    const hits = unwrap(await index.search(unwrap(parseQuery("risks register")), { match: "any" }));
    expect(hits.map((hit) => [hit.chunk.id, hit.context, hit.spans])).toEqual([
      [row.id, CONTEXT, []],
    ]);
  });

  test("spans fall in the chunk's text, never in its header", async () => {
    const { index } = await sheet();
    const [hit] = unwrap(await index.search(unwrap(parseQuery("risks ann")), { match: "all" }));
    expect(hit?.spans.map((span) => ROW.slice(span.start, span.end))).toEqual(["Ann"]);
  });

  test("withContexts attaches a header and leaves an unquoted score alone", async () => {
    const { store, row } = await sheet();
    const hit: { chunk: typeof row; score: number; context?: string } = { chunk: row, score: 2 };
    expect(unwrap(await withContexts(store, [hit]))).toEqual([{ ...hit, context: CONTEXT }]);
  });
});

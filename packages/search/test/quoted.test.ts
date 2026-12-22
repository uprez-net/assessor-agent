import { describe, expect, test } from "bun:test";
import {
  CHUNK_CONTEXTS_TABLE,
  CHUNKS_TABLE,
  EVIDENCE_FILES_TABLE,
  openStore,
  tableRecord,
} from "@aa/store";
import { chunkRecord, evidenceRecord, newSession, tempDataRoot, unwrap } from "@aa/store/testing";
import { openKeywordIndex } from "#src/keyword-index.ts";
import { parseQuery } from "#src/query.ts";
import { QUOTED_WEIGHT, quotedBelow } from "#src/quoted.ts";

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

  test("quotedBelow scales a quoted hit's score and keeps the rest in their order", async () => {
    const { store, own, quoted } = await thread();
    const ranked = unwrap(
      await quotedBelow(store, [
        { chunk: quoted, score: 3 },
        { chunk: own, score: 2 },
      ]),
    );
    expect(ranked).toEqual([
      { chunk: own, score: 2 },
      { chunk: quoted, score: 3 * QUOTED_WEIGHT },
    ]);
    expect(unwrap(await quotedBelow(store, []))).toEqual([]);
  });
});

import { describe, expect, test } from "bun:test";
import { CHUNK_CONTEXT_VERSION } from "@aa/core";
import { CHUNK_CONTEXTS_TABLE, tableRecord } from "@aa/store";
import { unwrap } from "@aa/store/testing";
import { headerFor, openVectorIndex } from "#src/index.ts";
import { engagement, SERVER_MODEL, wordEmbedder } from "./support.ts";

/**
 * A chunk is embedded with its context header before its text (#272): the header says what a
 * bare table row or a short paragraph is about. A chunk with no header is embedded as it is.
 */
describe("contextual embedding", () => {
  test("the embedder gets each chunk's header, a blank line and its text", async () => {
    const { store, session, chunks } = await engagement(["Owner: Ann | Status: Done", "Plain."]);
    const [row] = chunks;
    const context = "File: risk.xlsx | Sheet Risks · columns: Owner | Status";
    unwrap(
      await store.insertAll([
        tableRecord(CHUNK_CONTEXTS_TABLE, { id: row?.id, context, quoted: false } as never),
      ]),
    );
    const { embedder, requests } = wordEmbedder();
    const index = unwrap(await openVectorIndex(store, session));
    unwrap(await index.sync(embedder, unwrap(headerFor("synthetic-embed", SERVER_MODEL, 64))));
    expect(requests.flatMap((request) => request.texts)).toEqual([
      `${context}\n\nOwner: Ann | Status: Done`,
      "Plain.",
    ]);
  });

  test("the context form has a version, recorded in the index header", () => {
    expect(CHUNK_CONTEXT_VERSION).toBe(1);
    expect(unwrap(headerFor("synthetic-embed", SERVER_MODEL, 64)).chunkContext).toBe(1);
  });
});

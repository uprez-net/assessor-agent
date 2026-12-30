import { describe, expect, test } from "bun:test";
import { CHUNKS_TABLE, EVIDENCE_FILES_TABLE, openStore, tableRecord } from "@aa/store";
import {
  chunkRecord,
  errorCode,
  evidenceRecord,
  newSession,
  tempDataRoot,
  unwrap,
} from "@aa/store/testing";
import { kindsOfFiles, loadRuleInput } from "#src/load.ts";
import { documentMetadata } from "#src/metadata.ts";

/** Synthetic records only (guardrail 6). */
async function openTestStore() {
  const session = await newSession();
  return { session, store: unwrap(await openStore(await tempDataRoot(), session)) };
}

describe("loadRuleInput", () => {
  test("gives every evidence file with its own chunks, in the order they were stored", async () => {
    const { store } = await openTestStore();
    const policy = evidenceRecord("policies/patching.docx");
    const empty = evidenceRecord("scans/console.png");
    unwrap(await store.insert(EVIDENCE_FILES_TABLE, policy));
    unwrap(await store.insert(EVIDENCE_FILES_TABLE, empty));
    const first = chunkRecord(policy.id, "Patches are applied weekly.");
    const second = chunkRecord(policy.id, "Exceptions need approval.");
    unwrap(await store.insert(CHUNKS_TABLE, first));
    unwrap(await store.insert(CHUNKS_TABLE, second));
    const input = unwrap(await loadRuleInput(store));
    expect(input.documents.map((d) => [d.file.originalPath, d.chunks.map((c) => c.text)])).toEqual([
      ["policies/patching.docx", ["Patches are applied weekly.", "Exceptions need approval."]],
      ["scans/console.png", []],
    ]);
    unwrap(await store.close());
  });

  test("gives files the kinds the evidence register does, also with a long front page", async () => {
    const { store } = await openTestStore();
    const texts: [path: string, chunks: string[]][] = [
      ["a.md", ["Patching Policy\nDocument ID: POL-009", "Patches are applied weekly."]],
      ["b.md", [...Array<string>(300).fill(" "), "Backup Plan\nDocument ID: PLN-001"]],
      ["c.png", ["A console."]],
      ["d.txt", ["Nothing that names a kind."]],
      ["e.txt", []],
    ];
    for (const [path, chunks] of texts) {
      const file = evidenceRecord(path);
      const rows = chunks.map((text) => tableRecord(CHUNKS_TABLE, chunkRecord(file.id, text)));
      unwrap(await store.insertAll([tableRecord(EVIDENCE_FILES_TABLE, file), ...rows]));
    }
    const { documents } = unwrap(await loadRuleInput(store));
    const files = documents.map(({ file }) => file);
    const kinds = unwrap(await kindsOfFiles(store, files));
    expect(files.map(({ id }) => kinds.get(id))).toEqual(
      documents.map((document) => documentMetadata(document).kind),
    );
    expect(files.slice(0, 2).map(({ id }) => kinds.get(id))).toEqual(["policy", "plan"]);
    expect([...unwrap(await kindsOfFiles(store, files.slice(1, 2))).keys()]).toEqual(
      files.slice(1, 2).map(({ id }) => id),
    );
    unwrap(await store.close());
  });

  test("a locked engagement gives no input", async () => {
    const { session, store } = await openTestStore();
    session.lock();
    expect(errorCode(await loadRuleInput(store))).toBe("USER_ENGAGEMENT_LOCKED");
  });
});

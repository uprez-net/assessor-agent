import { Database } from "bun:sqlite";
import { describe, expect, test } from "bun:test";
import { stat, writeFile } from "node:fs/promises";
import { dirname, join } from "node:path";
import {
  AuditAction,
  AuditActor,
  AuditEntry,
  type AuditEvent,
  BlobId,
  CollectionId,
  ControlDetailsId,
  DecisionId,
  EngagementId,
  MemoryItemId,
  ProposalId,
  type RecordSchema,
  RfiId,
  ScopeMarkId,
} from "@aa/core";
import { AUDIT_TABLE, writeAuditSeal } from "#src/audit.ts";
import { defineTable } from "#src/codec.ts";
import { ENGAGEMENT_TABLE, openSealedReader, openStore, type TableCodec } from "#src/index.ts";
import { migrate } from "#src/migrate.ts";
import { MIGRATIONS } from "#src/migrations.ts";
import { auditRecord, evidenceRecord } from "./support/records.ts";
import { errorCode, newStore, reusableSession, tempDataRoot, unwrap } from "./support/session.ts";

const posix = process.platform !== "win32";

describe("the audit table", () => {
  test("is append-only: removing an entry is USER_CONFLICT and leaves it", async () => {
    const { store } = await newStore();
    const entry = auditRecord();
    unwrap(await store.insert(AUDIT_TABLE, entry));
    expect(errorCode(store.remove(AUDIT_TABLE, entry.id))).toBe("USER_CONFLICT");
    expect(unwrap(await store.get(AUDIT_TABLE, entry.id))).toEqual(entry);
    unwrap(await store.close());
  });

  test("keeps only the id, sequence number and chain link in clear (issue #101)", () => {
    const clear = AUDIT_TABLE.columns.filter((column) => !column.encrypted);
    expect(clear.map((column) => column.name)).toEqual(["id", "seq", "prev_hash"]);
  });

  test("seals every action and actor to one size, so the stored length tells none apart", async () => {
    const { store } = await newStore();
    const payloads: { [A in AuditAction]: Extract<AuditEvent, { action: A }>["payload"] } = {
      "engagement.created": {
        name: "Synthetic Pty Ltd",
        classification: "P",
        ismVersion: "2026.12",
        endpoint: "http://127.0.0.1:8080/v1",
        insecureLan: false,
      },
      "engagement.unlocked": { via: "recovery" },
      "engagement.locked": { reason: "manual" },
      "destroy.record_removed": {},
      "audit.resealed": { entries: 1, signedEntries: 1, signedHead: "a".repeat(64) },
      "evidence.ingested": (({ ingestedAt: _, ...file }) => ({ ...file, chunks: 1, entries: 0 }))(
        evidenceRecord(),
      ),
      "evidence.discarded": { blobId: BlobId.generate() },
      "model.called": {
        role: "chat",
        operation: "chat",
        provider: "llama-cpp",
        host: "127.0.0.1:8080",
        model: "synthetic-model",
        serverModel: null,
        serverVersion: null,
        promptVersion: null,
        chunkIds: [],
        repair: false,
        attempts: 1,
        requestBytes: 1,
        responseBytes: 1,
        promptTokens: null,
        completionTokens: null,
        durationMs: 1,
        outcome: "ok",
      },
      "search.ran": { mode: "keyword", backend: "fts5", match: "all", indexed: 0, hits: 1 },
      "model.key_forgotten": { role: "chat", provider: "openai" },
      "endpoint.probed": { host: "127.0.0.1:8080", answered: true, status: 200, tls: false },
      "control.details_recorded": {
        detailsId: ControlDetailsId.generate(),
        ismId: "ISM-1234",
        fields: ["implementation", "responsibility", "provider", "methods"],
      },
      "index.rebuilt": { embedded: 2 },
      "rules.settings_changed": { settings: ["assessmentDate", "expectedDocuments"] },
      "rules.ran": { task: "gaps", done: 10, skipped: 2, findings: 40 },
      "rules.exported": { task: "rfi", format: "xlsx", outputs: 2 },
      "audit.exported": { entries: 4 },
      "engagement.sealed": {
        evidence: 2,
        files: 3,
        auditEntries: 5,
        manifestSha256: "b".repeat(64),
      },
      "export.stored": { files: ["controls-matrix.xlsx"], rows: 2, undecided: 0, label: "OS" },
      "export.written": { files: ["controls-matrix.xlsx", "controls-matrix.csv"] },
      "rfi.raised": { rfis: 3, fromGaps: true },
      "rfi.updated": { rfiId: RfiId.generate(), status: "closed" },
      "memory.added": { id: MemoryItemId.generate(), kind: "note" },
      "memory.edited": { id: MemoryItemId.generate(), kind: "style" },
      "memory.deleted": { id: MemoryItemId.generate(), kind: "decision" },
      "memory.searched": { mode: "hybrid", match: "any", embedded: 3, hits: 2 },
      "ism.change_report": {
        from: "2026.06.18",
        to: "2026.09.4",
        added: 3,
        removed: 1,
        revised: 9,
      },
      "control.scope_marked": { markId: ScopeMarkId.generate(), ismId: "ISM-1234", inScope: false },
      "agent.gathered": { ismId: "ISM-1234", ruleFindings: 2, spans: 8, memoryItems: 1 },
      "agent.tool_called": { ismId: "ISM-1234", tool: "read_span", outcome: "ok", results: 1 },
      "agent.verified": { ismId: "ISM-1234", attempt: 2, passed: false, failed: ["quote-match"] },
      "agent.proposed": {
        proposalId: ProposalId.generate(),
        ismId: "ISM-1234",
        status: "proposed",
        outcome: "Not implemented",
        citations: 0,
      },
      "decision.recorded": {
        decisionId: DecisionId.generate(),
        proposalId: ProposalId.generate(),
        ismId: "ISM-1234",
        action: "reject",
        outcome: "Not assessed",
      },
      "connector.connected": {
        connector: "github",
        account: "synthetic-user",
        key: { from: "keychain" },
        authorised: true,
      },
      "connector.disconnected": { connector: "github" },
      "connector.collection_started": {
        collectionId: CollectionId.generate(),
        connector: "github",
        source: "github.com/synthetic/repository",
        version: "0".repeat(40),
        documents: ["README.md", "docs/a.md", "docs/b.md"],
        authorised: true,
      },
      "connector.collection_finished": {
        collectionId: CollectionId.generate(),
        complete: true,
        stored: 3,
        unchanged: 0,
        notStored: ["docs/b.md"],
        masked: 1,
      },
      "connector.partial_accepted": { collectionId: CollectionId.generate() },
      "model.configured": {
        config: {
          chat: {
            provider: "llama-cpp",
            baseUrl: "http://127.0.0.1:8080/v1",
            model: "synthetic-model",
            apiKey: { from: "none" },
          },
          embeddings: {
            provider: "llama-cpp",
            baseUrl: "http://127.0.0.1:8080/v1",
            model: "synthetic-embeddings",
            apiKey: { from: "none" },
          },
          allowHosted: false,
        },
      },
    };
    const sizes = new Set<string>();
    let seq = 0;
    for (const action of AuditAction.options) {
      for (const actor of AuditActor.options) {
        const entry = { ...auditRecord(), seq: seq++, actor, action };
        const row = unwrap(
          await store.insert(AUDIT_TABLE, { ...entry, payload: payloads[action] }),
        );
        sizes.add(`${(row.action as Uint8Array).length}/${(row.actor as Uint8Array).length}`);
      }
    }
    expect([...sizes]).toHaveLength(1);
    unwrap(await store.close());
  });

  test("refuses a payload that does not match its action", async () => {
    const { store } = await newStore();
    const entry = { ...auditRecord(), payload: { reason: "idle" } };
    expect(errorCode(await store.insert(AUDIT_TABLE, entry))).toBe("USER_INVALID_ARGUMENT");
    unwrap(await store.close());
  });
});

describe("the store's own tables", () => {
  test("are the only ones it takes: a hand-made or redefined audit codec is refused", async () => {
    const { store } = await newStore();
    const entry = auditRecord();
    const codecs: TableCodec<RecordSchema>[] = [
      defineTable("audit_log", 1, AuditEntry),
      { ...AUDIT_TABLE },
      { table: "audit_log", version: 1, schema: AuditEntry, columns: AUDIT_TABLE.columns },
    ];
    for (const codec of codecs) {
      expect(errorCode(await store.insert(codec, entry))).toBe("INTERNAL_UNEXPECTED");
      expect(errorCode(await store.get(codec, entry.id))).toBe("INTERNAL_UNEXPECTED");
      expect(errorCode(store.sealedRows(codec, "seq"))).toBe("INTERNAL_UNEXPECTED");
      expect(errorCode(store.remove(codec, entry.id))).toBe("INTERNAL_UNEXPECTED");
    }
    expect(unwrap(store.sealedRows(AUDIT_TABLE, "seq"))).toEqual([]);
    unwrap(await store.close());
  });
});

describe("sealed rows", () => {
  test("are the rows insert returned, as stored, in the order asked for", async () => {
    const { store } = await newStore();
    const first = auditRecord("first");
    const second = { ...auditRecord("second"), seq: 1 };
    const sealedSecond = unwrap(await store.insert(AUDIT_TABLE, second));
    const sealedFirst = unwrap(await store.insert(AUDIT_TABLE, first));
    expect(sealedFirst.payload).toBeInstanceOf(Uint8Array);
    expect(sealedFirst.seq).toBe(0);
    expect(unwrap(store.sealedRows(AUDIT_TABLE, "seq"))).toEqual([sealedFirst, sealedSecond]);
    unwrap(await store.close());
  });

  test("are ordered only by a clear column; anything else is a programmer error", async () => {
    const { store } = await newStore();
    expect(() => store.sealedRows(AUDIT_TABLE, "payload")).toThrow(TypeError);
    expect(() => store.sealedRows(AUDIT_TABLE, "seq; DROP TABLE audit_log")).toThrow(TypeError);
    unwrap(await store.close());
  });

  test("are refused while the session is locked", async () => {
    const { session, setLocked } = await reusableSession();
    const store = unwrap(await openStore(await tempDataRoot(), session));
    setLocked(true);
    expect(errorCode(store.sealedRows(AUDIT_TABLE, "seq"))).toBe("USER_ENGAGEMENT_LOCKED");
    expect(errorCode(await store.readSeal())).toBe("USER_ENGAGEMENT_LOCKED");
    expect(errorCode(await writeAuditSeal(store, "{}"))).toBe("USER_ENGAGEMENT_LOCKED");
    setLocked(false);
    unwrap(await store.close());
  });
});

describe("the seal file", () => {
  test("reads null before the first seal, then the text written, private to the user", async () => {
    const { store } = await newStore();
    expect(unwrap(await store.readSeal())).toBeNull();
    unwrap(await writeAuditSeal(store, '{"first":1}\n'));
    unwrap(await writeAuditSeal(store, '{"second":2}\n'));
    expect(unwrap(await store.readSeal())).toBe('{"second":2}\n');
    if (posix) expect((await stat(store.paths.seal)).mode & 0o777).toBe(0o600);
    unwrap(await store.close());
  });

  test("is written even after a crash left a partial seal", async () => {
    const { store } = await newStore();
    await writeFile(`${store.paths.seal}.partial`, "half a se");
    unwrap(await writeAuditSeal(store, "whole\n"));
    expect(unwrap(await store.readSeal())).toBe("whole\n");
    expect(await Bun.file(`${store.paths.seal}.partial`).exists()).toBe(false);
    unwrap(await store.close());
  });

  test("larger than any seal is SECURITY_TAMPER_DETECTED", async () => {
    const { store } = await newStore();
    await writeFile(store.paths.seal, "x".repeat(17 * 1024));
    expect(errorCode(await store.readSeal())).toBe("SECURITY_TAMPER_DETECTED");
    unwrap(await store.close());
  });
});

describe("the sealed reader", () => {
  test("reads the rows and the seal of a closed engagement with no session", async () => {
    const { store } = await newStore();
    const sealed = unwrap(await store.insert(AUDIT_TABLE, auditRecord()));
    unwrap(await writeAuditSeal(store, "seal\n"));
    unwrap(await store.close());
    const dataRoot = dirname(dirname(store.paths.root));
    const reader = unwrap(openSealedReader(dataRoot, store.engagementId));
    expect(unwrap(reader.sealedRows(AUDIT_TABLE, "seq"))).toEqual([sealed]);
    expect(unwrap(await reader.readSeal())).toBe("seal\n");
    expect(reader.paths.root).toBe(store.paths.root);
    reader.close();
  });

  test("changes nothing on disk", async () => {
    const { store } = await newStore();
    unwrap(await store.insert(AUDIT_TABLE, auditRecord()));
    unwrap(await store.close());
    const before = await Bun.file(store.paths.database).bytes();
    const reader = unwrap(openSealedReader(dirname(dirname(store.paths.root)), store.engagementId));
    expect(unwrap(reader.sealedRows(AUDIT_TABLE, "seq"))).toHaveLength(1);
    expect(unwrap(reader.sealedRows(ENGAGEMENT_TABLE, "id"))).toEqual([]);
    reader.close();
    expect(await Bun.file(store.paths.database).bytes()).toEqual(before);
  });

  test("an unknown engagement is USER_NOT_FOUND, and nothing is created", async () => {
    const dataRoot = await tempDataRoot();
    const id = EngagementId.generate();
    expect(errorCode(openSealedReader(dataRoot, id))).toBe("USER_NOT_FOUND");
    expect(await Bun.file(join(dataRoot, "engagements", id, "db.sqlite")).exists()).toBe(false);
    expect(errorCode(openSealedReader(dataRoot, "../x"))).toBe("USER_INVALID_ARGUMENT");
  });

  test("a database from before the audit table has no audit rows", async () => {
    const { store } = await newStore();
    unwrap(await store.close());
    const db = new Database(store.paths.database);
    unwrap(migrate(db, MIGRATIONS, 1));
    db.close();
    const reader = unwrap(openSealedReader(dirname(dirname(store.paths.root)), store.engagementId));
    expect(unwrap(reader.sealedRows(AUDIT_TABLE, "seq"))).toEqual([]);
    reader.close();
  });

  test("a database from a newer aa is USER_CONFLICT", async () => {
    const { store } = await newStore();
    unwrap(await store.close());
    const db = new Database(store.paths.database);
    db.exec(`PRAGMA user_version = ${MIGRATIONS.length + 1}`);
    db.close();
    const dataRoot = dirname(dirname(store.paths.root));
    expect(errorCode(openSealedReader(dataRoot, store.engagementId))).toBe("USER_CONFLICT");
  });
});

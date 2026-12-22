import { Database } from "bun:sqlite";
import { describe, expect, test } from "bun:test";
import { mkdir, writeFile } from "node:fs/promises";
import { join, sep } from "node:path";
import {
  ChunkId,
  ControlDetailsId,
  DecisionId,
  EvidenceFileId,
  type MemoryItem,
  MemoryItemId,
  type MemoryVector,
  PromptVersion,
  type Proposal,
  ProposalId,
  RfiId,
  RuleSettingsId,
  ScopeMarkId,
} from "@aa/core";
import { sha256Of } from "@aa/crypto";
import { AUDIT_TABLE } from "#src/audit.ts";
import {
  CHUNK_CONTEXTS_TABLE,
  CHUNKS_TABLE,
  CONTROL_DETAILS_TABLE,
  DECISIONS_TABLE,
  ENGAGEMENT_TABLE,
  EVIDENCE_FILES_TABLE,
  MEMORY_ITEMS_TABLE,
  MEMORY_VECTORS_TABLE,
  PROPOSALS_TABLE,
  RFIS_TABLE,
  RULE_SETTINGS_TABLE,
  SCOPE_MARKS_TABLE,
} from "#src/index.ts";
import { TABLES } from "#src/tables.ts";
import { canaryForms, scanForCanaries } from "./support/canary.ts";
import { auditRecord, chunkRecord, engagementRecord, evidenceRecord } from "./support/records.ts";
import { bytesSource, collectingSink, newStore, tempDataRoot, unwrap } from "./support/session.ts";

/** Large enough for several 64 KiB chunks, so chunk boundaries are covered too. */
const body = (line: string) => Buffer.from(line.repeat(Math.ceil(200_000 / line.length)));
const EVIDENCE_LINE = "CANARY-evidence-body-5d2a ";

/**
 * BUILD-SPEC principle P2 and the P1-T4 acceptance criterion: after rows with a distinctive canary
 * in every encrypted column, an evidence blob and a temp file are written, no form of any canary is
 * anywhere in the engagement folder: database, `-wal`, `-shm`, evidence, temp files and file names.
 */
const CANARY = {
  name: "CANARY-engagement-name-\u03a9-7f3a9c41",
  originalPath: "C:\\Clients\\CANARY-path-b81e\\board minutes.docx",
  /** The real digest of the evidence body: a 64-character canary no other value shares. */
  sha256: sha256Of(body(EVIDENCE_LINE)).toHex(),
  mediaType: "application/x-canary-media-c0ffee",
  sizeBytes: 9_135_792_468,
  text: "CANARY chunk text \u2014 the firewall admin password is Tr0ub4dor-5e1f",
  page: 8_642_097_531,
  lineStart: 7_531_902_468,
  lineEnd: 7_531_902_469,
  cellRange: "QZX987654:QZY987655",
  tokens: 6_420_135_798,
  /** The engagement name inside an audit entry's payload. */
  payload: "CANARY-audit-payload-name-3e9d",
  /** An audit entry's time, actor and action: sealed too (issue #101), so none is on disk. */
  at: "2031-07-19T13:57:24.681Z",
  /** Not "assessor": that is also the name of a decision's column, in clear in the schema. */
  actor: "system",
  action: "engagement.created",
  suppliedBy: "CANARY-supplier-Acme-ISSO-64b0",
  parseFailure: "watchdog_unavailable",
  entries: "CANARY-inner-entry-a07d.txt",
  entryPath: "CANARY-chunk-entry-path-19fe.txt",
  /** A file's label is one of five two-letter codes: too short to scan for, so not scanned. */
  label: "TS",
  /** A scope mark's control, reason and whether it is in scope (a boolean: not scanned). */
  ismId: "ISM-8642",
  reason: "CANARY-scope-reason-no-wireless-5b17",
  inScope: false,
  evidence: EVIDENCE_LINE,
  temp: "CANARY-temp-file-91c3 ",
  /** A memory item (P3-T3): its kind and decision are closed sets, too short to scan for. */
  kind: "decision",
  decision: "Alternate control",
  ismIds: "ISM-8642",
  spans: "CANARY-memory-span-quote-2c7e",
  createdAt: "2032-03-14T15:09:26.535Z",
  updatedAt: "2033-08-27T18:28:18.284Z",
  revision: 5_318_008_642,
  header: "CANARY-embed-model-4b1d",
  /** Eight int8 components, as base64. */
  vector: Buffer.from("CANVEC!!").toString("base64"),
  /** The rule settings (P3-T5): every field sealed. */
  assessmentDate: "2047-08-13",
  expectedDocuments: "CANARY-expected-document-title-4c1b",
  scope: "ISM-9731",
  columnMappings: "CANARY-mapped-sheet-path-8e2f.xlsx",
  lintRules: "CANARY-lint-message-0d7a",
  houseStyle: "CANARY-house-style-template-5b93",
  interviews: "CANARY-interview-question-2a6e",
  justifications: "CANARY-justification-reason-71fd",
  /** A request for information (P3-T5): its status and dates are sealed too; `ismIds` above. */
  question: "CANARY-rfi-question-36c8",
  /** A request's status is one of three short words, so it is not scanned for. */
  status: "closed",
  answer: "CANARY-rfi-answer-after-e04b",
  /** The answer the request had before it was updated in place: gone from the disk too. */
  answerBefore: "CANARY-rfi-answer-before-a9d2",
  raisedAt: "2043-02-27",
  due: "2043-05-19",
  closedAt: "2044-11-06",
  /** An agent proposal (P5-T3): its outcome, quality and tools are closed sets, not scanned. */
  outcome: "Alternate control",
  evidenceQuality: "Fair",
  rationale: "CANARY-proposal-rationale-3f6a",
  citations: "CANARY-proposal-cited-quote-9b2e",
  guards: "CANARY-guard-message-c47d",
  tools: "read_span",
  memoryItemIds: MemoryItemId.generate(),
  model: "CANARY-model-name-6d2f",
  promptVersion: "canary-prompt-8e1a@7",
  /**
   * An assessor's decision (P5-T5): its control, action, outcome, reason and time are planted as
   * above (its action, a closed set, is not). Its proposal id is that proposal's id, in clear in
   * its own table, so it is not scanned for.
   */
  proposalId: "the planted proposal's id",
  assessor: "CANARY-assessor-name-Jo-Bloggs-58ae",
  /**
   * An assessor's control details (#172, #173): its control, assessor and time as above. Its
   * responsibility and methods are closed sets, too short to scan for.
   */
  implementation: "CANARY-implementation-mfa-on-vpn-7c2b",
  responsibility: "Shared",
  provider: "CANARY-provider-Acme-Cloud-41d9",
  methods: "Examine",
  businessDecision: "CANARY-business-decision-legacy-app-6e0f",
  remediation: "CANARY-remediation-patch-monthly-93ab",
  remediationDue: "2045-09-17",
  /** A chunk's context header (#272); whether it is quoted email text is a flag, not scanned for. */
  context: "CANARY-context-header-Backup-policy-5d1f",
  quoted: true,
} as const;
const UNSCANNED: ReadonlySet<string> = new Set([
  "quoted",
  "label",
  "inScope",
  "kind",
  "decision",
  "status",
  "outcome",
  "evidenceQuality",
  "tools",
  "proposalId",
  "responsibility",
  "methods",
]);
const CANARIES = Object.entries(CANARY)
  .filter(([field]) => !UNSCANNED.has(field))
  .map(([, value]) => String(value));

const memoryRecord = (chunkId: ChunkId): MemoryItem => ({
  id: MemoryItemId.generate(),
  kind: CANARY.kind,
  text: CANARY.text,
  ismIds: [CANARY.ismIds],
  spans: [{ chunkId, start: 0, end: 6, quote: CANARY.spans }],
  decision: { action: "edit", outcome: CANARY.decision },
  createdAt: CANARY.createdAt,
  updatedAt: CANARY.updatedAt,
  revision: CANARY.revision,
});

const proposalRecord = (chunkId: ChunkId): Proposal => ({
  id: ProposalId.generate(),
  ismId: CANARY.ismId,
  status: "needs-assessor",
  outcome: CANARY.outcome,
  evidenceQuality: CANARY.evidenceQuality,
  rationale: CANARY.rationale,
  citations: [{ chunkId, start: 0, end: 9, quote: CANARY.citations }],
  guards: [{ guard: "quote-match", attempt: 2, passed: false, message: CANARY.guards }],
  tools: [CANARY.tools],
  memoryItemIds: [CANARY.memoryItemIds],
  model: CANARY.model,
  promptVersion: PromptVersion.parse(CANARY.promptVersion),
  createdAt: CANARY.createdAt,
});

const memoryVectorRecord = (id: MemoryItemId): MemoryVector => ({
  id,
  revision: CANARY.revision,
  header: { model: CANARY.header, serverModel: null, dimensions: 8, quantisation: "int8" },
  vector: CANARY.vector,
});

function plantedSettings() {
  const { assessmentDate, scope } = CANARY;
  return {
    id: RuleSettingsId.generate(),
    assessmentDate,
    expectedDocuments: [{ documentId: "SSP-001", title: CANARY.expectedDocuments }],
    scope: [scope],
    columnMappings: [{ path: CANARY.columnMappings, columns: { controlId: "Control" } }],
    lintRules: {
      checks: [
        {
          id: "firm-check",
          column: "justification" as const,
          pattern: "tbd",
          when: "matches" as const,
          severity: "error" as const,
          message: CANARY.lintRules,
        },
      ],
    },
    houseStyle: { templates: { "Not implemented": CANARY.houseStyle } },
    interviews: [{ role: "System owner", question: CANARY.interviews, ismIds: [scope], bring: [] }],
    justifications: [
      {
        ismId: scope,
        outcome: "Not applicable" as const,
        values: { reason: CANARY.justifications },
      },
    ],
  };
}

async function plantedStore() {
  const { store, session } = await newStore();
  const engagement = engagementRecord(CANARY.name, session.engagementId);
  const evidence = {
    ...evidenceRecord(CANARY.originalPath),
    sha256: CANARY.sha256,
    mediaType: CANARY.mediaType,
    sizeBytes: CANARY.sizeBytes,
    label: CANARY.label,
    suppliedBy: CANARY.suppliedBy,
    parseStatus: "failed" as const,
    parseFailure: CANARY.parseFailure,
    entries: [{ path: [CANARY.entries], status: "parsed" as const, mediaType: "text/plain" }],
  };
  const { text, page, lineStart, lineEnd, cellRange, tokens } = CANARY;
  const chunk = {
    ...chunkRecord(evidence.id, text),
    entryPath: [CANARY.entryPath],
    ...{ page, lineStart, lineEnd, cellRange, tokens },
  };
  unwrap(await store.insert(ENGAGEMENT_TABLE, engagement));
  unwrap(await store.insert(EVIDENCE_FILES_TABLE, evidence));
  unwrap(await store.insert(CHUNKS_TABLE, chunk));
  const context = { id: chunk.id, context: CANARY.context, quoted: CANARY.quoted };
  unwrap(await store.insert(CHUNK_CONTEXTS_TABLE, context));
  const { at, actor, action } = CANARY;
  const audit = { ...auditRecord(CANARY.payload), at, actor, action };
  unwrap(await store.insert(AUDIT_TABLE, audit));
  const { ismId, inScope, reason } = CANARY;
  const scope = { id: ScopeMarkId.generate(), ismId, inScope, reason };
  unwrap(await store.insert(SCOPE_MARKS_TABLE, scope));
  const memory = memoryRecord(chunk.id);
  unwrap(await store.insert(MEMORY_ITEMS_TABLE, memory));
  unwrap(await store.insert(MEMORY_VECTORS_TABLE, memoryVectorRecord(memory.id)));
  const proposal = proposalRecord(chunk.id);
  unwrap(await store.insert(PROPOSALS_TABLE, proposal));
  const { outcome, rationale, assessor, at: decidedAt } = CANARY;
  const decision = { id: DecisionId.generate(), proposalId: proposal.id, ismId, outcome };
  const decided = { ...decision, action: "reject" as const, rationale, assessor, at: decidedAt };
  unwrap(await store.insert(DECISIONS_TABLE, decided));
  const details = {
    id: ControlDetailsId.generate(),
    ismId,
    implementation: CANARY.implementation,
    responsibility: CANARY.responsibility,
    provider: CANARY.provider,
    methods: [CANARY.methods],
    businessDecision: CANARY.businessDecision,
    remediation: CANARY.remediation,
    remediationDue: CANARY.remediationDue,
    assessor,
    at: decidedAt,
  };
  unwrap(await store.insert(CONTROL_DETAILS_TABLE, details));
  unwrap(await store.writeEvidence(evidence.blobId, bytesSource(body(CANARY.evidence))));
  const temp = store.tempFile();
  unwrap(await temp.write(bytesSource(body(CANARY.temp))));
  const settings = plantedSettings();
  unwrap(await store.insert(RULE_SETTINGS_TABLE, settings));
  const { ismIds, question, raisedAt, due, closedAt } = CANARY;
  const before = { id: RfiId.generate(), ismIds: [ismIds], question, raisedAt, due };
  unwrap(
    await store.insert(RFIS_TABLE, { ...before, status: "answered", answer: CANARY.answerBefore }),
  );
  const rfi = { ...before, status: CANARY.status, answer: CANARY.answer, closedAt };
  expect(unwrap(await store.update(RFIS_TABLE, rfi))).toBe(true);
  const rows = {
    engagement,
    evidence,
    chunk,
    context,
    audit,
    scope,
    memory,
    settings,
    rfi,
    proposal,
    decided,
    details,
  };
  return { store, temp, rows };
}

describe("canary scan of the engagement folder", () => {
  test("every encrypted column of every table gets a canary", () => {
    const encrypted = TABLES.flatMap((table) => table.columns.filter((column) => column.encrypted));
    const planted = new Set(Object.keys(CANARY));
    expect(encrypted.length).toBeGreaterThan(0);
    for (const column of encrypted) expect(planted.has(column.field)).toBe(true);
  });

  test("no canary is on disk while open, after a checkpoint and after close", async () => {
    const { store, temp, rows } = await plantedStore();
    const root = store.paths.root;

    // The data really was written and reads back: the scan below is not vacuous.
    expect(unwrap(await store.get(ENGAGEMENT_TABLE, rows.engagement.id))).toEqual(rows.engagement);
    expect(unwrap(await store.get(EVIDENCE_FILES_TABLE, rows.evidence.id))).toEqual(rows.evidence);
    expect(unwrap(await store.get(CHUNKS_TABLE, rows.chunk.id))).toEqual(rows.chunk);
    expect(unwrap(await store.get(CHUNK_CONTEXTS_TABLE, rows.context.id))).toEqual(rows.context);
    expect(unwrap(await store.get(AUDIT_TABLE, rows.audit.id))).toEqual(rows.audit);
    expect(unwrap(await store.get(SCOPE_MARKS_TABLE, rows.scope.id))).toEqual(rows.scope);
    expect(unwrap(await store.get(RULE_SETTINGS_TABLE, rows.settings.id))).toEqual(rows.settings);
    expect(unwrap(await store.get(RFIS_TABLE, rows.rfi.id))).toEqual(rows.rfi);
    expect(unwrap(await store.get(MEMORY_ITEMS_TABLE, rows.memory.id))).toEqual(rows.memory);
    expect(unwrap(await store.get(PROPOSALS_TABLE, rows.proposal.id))).toEqual(rows.proposal);
    expect(unwrap(await store.get(DECISIONS_TABLE, rows.decided.id))).toEqual(rows.decided);
    expect(unwrap(await store.get(CONTROL_DETAILS_TABLE, rows.details.id))).toEqual(rows.details);
    const evidence = collectingSink();
    unwrap(await store.readEvidence(rows.evidence, evidence.sink));
    expect(evidence.bytes().equals(body(CANARY.evidence))).toBe(true);
    const scratch = collectingSink();
    unwrap(await temp.read(scratch.sink));
    expect(scratch.bytes().equals(body(CANARY.temp))).toBe(true);

    const open = await scanForCanaries(root, CANARIES);
    expect(open.files).toContain("db.sqlite-wal");
    expect(open.files).toContain("db.sqlite-shm");
    expect(open.files).toContain(join("evidence", `${rows.evidence.blobId}.enc`));
    expect(open.files.some((file) => file.startsWith(`tmp${sep}`))).toBe(true);
    expect(open.hits).toEqual([]);

    // Rows removed and written again: freed pages (secure_delete) and the freelist hold no canary.
    unwrap(store.remove(CHUNKS_TABLE, rows.chunk.id));
    unwrap(store.remove(EVIDENCE_FILES_TABLE, rows.evidence.id));
    const evidenceAgain = { ...rows.evidence, id: EvidenceFileId.generate() };
    unwrap(await store.insert(EVIDENCE_FILES_TABLE, evidenceAgain));
    const chunkAgain = { ...rows.chunk, id: ChunkId.generate(), fileId: evidenceAgain.id };
    unwrap(await store.insert(CHUNKS_TABLE, chunkAgain));
    expect(unwrap(await store.get(CHUNKS_TABLE, rows.chunk.id))).toBeNull();
    expect(unwrap(await store.get(CHUNKS_TABLE, chunkAgain.id))).toEqual(chunkAgain);
    expect((await scanForCanaries(root, CANARIES)).hits).toEqual([]);

    unwrap(store.checkpoint());
    const checkpointed = await scanForCanaries(root, CANARIES);
    expect(checkpointed.hits).toEqual([]);
    // The rows are in the main database file now: plaintext ids are there, canaries are not.
    const db = await Bun.file(join(root, "db.sqlite")).bytes();
    expect(Buffer.from(db).includes(Buffer.from(chunkAgain.id))).toBe(true);

    unwrap(await store.close());
    const closed = await scanForCanaries(root, CANARIES);
    expect(closed.files).toContain("db.sqlite");
    expect(closed.hits).toEqual([]);
  });
});

describe("the canary scanner", () => {
  test("finds a canary in every form it looks for, at any alignment", async () => {
    const folder = await tempDataRoot();
    await mkdir(join(folder, "nested"));
    const canary = CANARY.text;
    const utf8 = Buffer.from(canary);
    const planted: Record<string, Buffer> = {
      "utf-8": utf8,
      "utf-16le": Buffer.from(canary, "utf16le"),
      "utf-16be": Buffer.from(canary, "utf16le").swap16(),
      hex: Buffer.from(utf8.toString("hex")),
      json: Buffer.from(JSON.stringify({ text: canary })),
    };
    for (const shift of [0, 1, 2]) {
      const framed = Buffer.concat([Buffer.alloc(shift, 7), utf8, Buffer.from("tail")]);
      planted[`base64+${shift}`] = Buffer.from(framed.toString("base64"));
    }
    for (const [form, bytes] of Object.entries(planted)) {
      await writeFile(join(folder, "nested", form), Buffer.concat([Buffer.from("x"), bytes]));
    }
    const { hits } = await scanForCanaries(folder, [canary]);
    for (const form of Object.keys(planted)) {
      expect(hits.some((hit) => hit.file.endsWith(form) && hit.form === form)).toBe(true);
    }
    expect([...canaryForms(canary).keys()].sort()).toEqual(Object.keys(planted).sort());
  });

  test("finds an integer canary stored as a binary SQLite integer or double", async () => {
    const folder = await tempDataRoot();
    const db = new Database(join(folder, "binary.sqlite"));
    db.exec("CREATE TABLE t (i INTEGER)");
    db.query("INSERT INTO t VALUES ($i)").run({ $i: CANARY.page });
    db.close();
    const double = Buffer.alloc(8);
    double.writeDoubleBE(CANARY.tokens);
    await writeFile(join(folder, "double"), Buffer.concat([Buffer.from("x"), double]));
    const formsOf = async (canary: number) =>
      (await scanForCanaries(folder, [String(canary)])).hits.map((hit) => hit.form);
    expect(await formsOf(CANARY.page)).toEqual(["int48-be"]);
    expect(await formsOf(CANARY.tokens)).toEqual(["float64-be"]);
    const bigger = [...canaryForms(String(2 ** 50)).keys()];
    expect(bigger).toContain("int64-be");
    expect(bigger).not.toContain("int48-be");
  });

  test("finds a canary in a file name", async () => {
    const folder = await tempDataRoot();
    await writeFile(join(folder, CANARY.evidence.trim()), "");
    const { hits } = await scanForCanaries(folder, [CANARY.evidence.trim()]);
    expect(hits).toHaveLength(1);
  });
});

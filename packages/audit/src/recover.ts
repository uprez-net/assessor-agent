import {
  type AuditEntry,
  AuditEvent,
  aaError,
  type ConnectorState,
  connectorsAfter,
  err,
  GENESIS_AUDIT_ACTION,
  NO_CONNECTORS,
  ok,
  type ProviderConfig,
  type Result,
  type TableRowsDigest,
} from "@aa/core";
import type { AuditSigner } from "@aa/crypto";
import type { EngagementStore, SealedRow } from "@aa/store";
import { AUDIT_TABLE } from "@aa/store/audit";
import { inspect, sealTextOf } from "#src/inspect.ts";

/**
 * Opening an existing log: the stored chain is checked against `audit/seal.json` with the
 * signer's public key pinned, and the only thing ever recovered is what a crash of our own writer
 * can leave behind. The writer inserts an entry, then signs the new head; it never inserts a
 * second entry while the first is unsigned (log.ts). So a crash leaves at most one entry after
 * the signed head, and a recovery that crashed in turn adds only `audit.resealed` entries after
 * it. Anything else is tampering, a missing seal included: `aa init` writes the first seal before
 * the engagement counts as created (P1-T6), so a log with no seal was never ours to sign.
 */

export const TAMPERED = aaError(
  "SECURITY_TAMPER_DETECTED",
  "The audit log failed verification; run `aa audit verify` for details",
);
export const MALFORMED_ROW = aaError(
  "SECURITY_TAMPER_DETECTED",
  "A stored audit entry is malformed",
);

export const RESEALED_ACTION: "audit.resealed" = "audit.resealed" satisfies AuditEvent["action"];

/** Where the chain stands: its length and newest hash. */
export interface ChainState {
  entries: number;
  head: Uint8Array<ArrayBuffer>;
}

/** The first event of every log: the engagement's creation. */
export type GenesisAuditEvent = Extract<AuditEvent, { action: typeof GENESIS_AUDIT_ACTION }>;
/** What the creation recorded. */
export type CreatedPayload = GenesisAuditEvent["payload"];

/** A checked log: where it stands, and the recovery event to append when its tail is unsigned. */
export interface LoadedChain {
  readonly state: ChainState;
  /** What the first entry, sealed and signed into the chain, recorded at `aa init`. */
  readonly created: CreatedPayload;
  readonly recovery: Extract<AuditEvent, { action: typeof RESEALED_ACTION }> | null;
  /** The newest `model.configured` entry's config, or null when the log has none. */
  readonly modelConfig: ProviderConfig | null;
  /** What the engagement is connected to, and its collections that did not finish. */
  readonly connectors: ConnectorState;
  /**
   * The row digests of the last entry, when it is an `engagement.locked` that recorded them: the
   * last session closed cleanly, and the stored rows must still be what it recorded (issue #102).
   */
  readonly lockedRows: readonly TableRowsDigest[] | null;
}

type Hashes = readonly Uint8Array<ArrayBuffer>[];

/** True if a reseal's payload says what it signed over: its unsigned entries, then the head. */
function resealAddsUp(entry: AuditEntry, hashes: Hashes) {
  const event = AuditEvent.safeParse({ action: entry.action, payload: entry.payload });
  if (!event.success || event.data.action !== RESEALED_ACTION) return false;
  const { entries, signedEntries, signedHead } = event.data.payload;
  return signedEntries + entries === entry.seq && hashes[signedEntries - 1]?.toHex() === signedHead;
}

/**
 * Opens every entry with the data key. The store opens each sealed column (when, who, what and
 * the payload), which is bound to its row id and to every clear column (sequence number and
 * chain link included), so only rows this engagement wrote pass. The unlock has already proven
 * the key, so a cell that does not open was not written by it: tampering, not a wrong passphrase.
 */
export async function openEntries(
  store: EngagementStore,
  rows: readonly SealedRow[],
): Promise<Result<AuditEntry[]>> {
  const entries: AuditEntry[] = [];
  for (const row of rows) {
    const entry = await store.get(AUDIT_TABLE, String(row.id));
    if (!entry.ok && entry.error.code === "SECURITY_DECRYPT_FAILED") return err(TAMPERED);
    if (!entry.ok) return entry;
    if (entry.value === null) return err(MALFORMED_ROW);
    entries.push(entry.value);
  }
  return ok(entries);
}

/** The creation's payload when the first entry is the engagement's creation, else null. */
function createdPayload(entries: readonly AuditEntry[]): CreatedPayload | null {
  const first = entries[0];
  const event = AuditEvent.safeParse({ action: first?.action, payload: first?.payload });
  return event.success && event.data.action === GENESIS_AUDIT_ACTION ? event.data.payload : null;
}

/** The config the newest `model.configured` entry recorded, or null when there is none. */
function newestModelConfig(entries: readonly AuditEntry[]): ProviderConfig | null {
  for (const entry of entries.toReversed()) {
    const event = AuditEvent.safeParse({ action: entry.action, payload: entry.payload });
    if (event.success && event.data.action === "model.configured") return event.data.payload.config;
  }
  return null;
}

/** The rows the last entry recorded, when it is a lock that recorded them; else null. */
function lockedRowsOf(entries: readonly AuditEntry[]): readonly TableRowsDigest[] | null {
  const last = entries.at(-1);
  const event = AuditEvent.safeParse({ action: last?.action, payload: last?.payload });
  if (!event.success || event.data.action !== "engagement.locked") return null;
  return event.data.payload.rows ?? null;
}

/**
 * What only the data key shows (`aa audit verify` reads no sealed column): the first entry is the
 * engagement's creation; after the signed head comes at most one entry of any kind, then only
 * `audit.resealed` entries (a crash's tail); and every reseal adds up: `signedEntries + entries`
 * is its own sequence number and `signedHead` the hash of the last entry it counts as signed,
 * which catches a writer that recorded them wrong.
 */
function entriesAddUp(entries: readonly AuditEntry[], signedEntries: number, hashes: Hashes) {
  if (createdPayload(entries) === null) return false;
  const tail = entries.slice(signedEntries + 1);
  if (!tail.every((entry) => entry.action === RESEALED_ACTION)) return false;
  return entries.every((entry) => entry.action !== RESEALED_ACTION || resealAddsUp(entry, hashes));
}

/** The stored log, checked; SECURITY_TAMPER_DETECTED for anything but a crash's unsigned tail. */
export async function loadChain(
  store: EngagementStore,
  signer: AuditSigner,
): Promise<Result<LoadedChain>> {
  const rows = store.sealedRows(AUDIT_TABLE, "seq");
  if (!rows.ok) return rows;
  const seal = sealTextOf(await store.readSeal());
  if (!seal.ok) return seal;
  const { report, chain } = await inspect(
    store.engagementId,
    rows.value,
    seal.value,
    signer.publicKey,
  );
  const kind = report.problem?.kind;
  if ((kind !== undefined && kind !== "unsigned_entries") || !chain.ok) return err(TAMPERED);
  const head = chain.hashes.at(-1);
  const { signedEntries, head: signedHead } = report;
  if (head === undefined || signedEntries === null || signedHead === null) return err(TAMPERED);
  const entries = await openEntries(store, rows.value);
  if (!entries.ok) return entries;
  const created = createdPayload(entries.value);
  if (created === null || !entriesAddUp(entries.value, signedEntries, chain.hashes)) {
    return err(TAMPERED);
  }
  const unsigned = rows.value.length - signedEntries;
  const recovery =
    unsigned === 0
      ? null
      : {
          action: RESEALED_ACTION,
          payload: { entries: unsigned, signedEntries, signedHead },
        };
  const modelConfig = newestModelConfig(entries.value);
  const lockedRows = lockedRowsOf(entries.value);
  const state = { entries: rows.value.length, head };
  const connectors = entries.value.reduce(connectorsAfter, NO_CONNECTORS);
  return ok({ state, created, recovery, modelConfig, connectors, lockedRows });
}

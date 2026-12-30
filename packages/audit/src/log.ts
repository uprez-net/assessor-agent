import {
  type AuditActor,
  type AuditEntry,
  AuditEntryId,
  type AuditEvent,
  type AuditSigningKeyRecord,
  aaError,
  type ClockPort,
  type ConnectorState,
  checkAuditEvent,
  connectorsAfter,
  err,
  GENESIS_AUDIT_ACTION,
  NO_CONNECTORS,
  ok,
  type ProviderConfig,
  type Result,
  systemClock,
} from "@aa/core";
import {
  type AuditSigner,
  type EngagementSession,
  isRecoveryCode,
  openAuditSigningKey,
} from "@aa/crypto";
import { ENGAGEMENT_TABLE, type EngagementStore } from "@aa/store";
import { AUDIT_TABLE, writeAuditSeal } from "@aa/store/audit";
import { entryHash, genesisHash } from "#src/chain.ts";
import {
  type ChainState,
  type CreatedPayload,
  type GenesisAuditEvent,
  loadChain,
  MALFORMED_ROW,
} from "#src/recover.ts";
import { checkRows } from "#src/rows.ts";
import { sealText, signSeal } from "#src/seal.ts";

/** The signed head after an append: how many entries the chain holds and its newest hash. */
export interface AuditHead {
  readonly entries: number;
  readonly head: string;
}

/** An engagement's audit log, open for appending while the engagement is unlocked. */
export interface AuditLog {
  /**
   * Appends one event (secret-shaped text redacted, then checked against its schema), seals its
   * payload through the store, links it to the chain and signs the new head into
   * `audit/seal.json`. Appends run one at a time, in call order. When the last append's seal
   * could not be written, the next append signs that head first and, if it still cannot, is
   * refused before it writes anything: at most one entry is ever left unsigned.
   */
  append(actor: AuditActor, event: AuditEvent): Promise<Result<AuditHead>>;
  /**
   * What the engagement's creation recorded (its first entry, sealed and signed into the chain):
   * the values `engagement.toml` is checked against, since the folder's plain files can be edited.
   */
  readonly created: CreatedPayload;
  /**
   * The engagement's model configuration: the config of the newest `model.configured` entry,
   * sealed and signed into the chain, or null when none was recorded (Amendment A1, A1-T4). It
   * follows this log's own appends.
   */
  readonly modelConfig: ProviderConfig | null;
  /** The engagement's connectors (Amendment A8), from the same entries; it follows appends too. */
  readonly connectors: ConnectorState;
}

export interface OpenAuditLogInput {
  readonly store: EngagementStore;
  readonly session: EngagementSession;
  /** The audit signing key record from `engagement.toml`. */
  readonly signingKey: AuditSigningKeyRecord;
  readonly clock?: ClockPort;
}

export type { GenesisAuditEvent } from "#src/recover.ts";

export interface CreateAuditLogInput extends OpenAuditLogInput {
  readonly actor: AuditActor;
  readonly genesis: GenesisAuditEvent;
}

const OTHER_STORE = aaError("USER_INVALID_ARGUMENT", "The store is another engagement's");
const NOT_GENESIS = aaError(
  "USER_INVALID_ARGUMENT",
  "An engagement's audit log must start with its creation",
);
const EXISTS = aaError("USER_CONFLICT", "The engagement already has an audit log");
const LOCKED = aaError("USER_ENGAGEMENT_LOCKED", "The engagement is locked");

/** The checks both entry points share: the store is the session's and the signing key opens. */
async function openSigner(input: OpenAuditLogInput): Promise<Result<AuditSigner>> {
  const { store, session } = input;
  if (store.engagementId !== session.engagementId) return err(OTHER_STORE);
  const root = session.rootKey();
  if (!root.ok) return root;
  return openAuditSigningKey(root.value, session.engagementId, input.signingKey);
}

/** The appending side of a log whose chain stands at `state`, signed with `opened`. */
function auditWriter(
  input: OpenAuditLogInput,
  opened: AuditSigner,
  state: ChainState,
  created: CreatedPayload,
  recorded: Pick<AuditLog, "modelConfig" | "connectors">,
): AuditLog {
  const { store, session } = input;
  const clock = input.clock ?? systemClock;
  let signer: AuditSigner | undefined = opened;
  session.onLock(() => {
    signer = undefined;
  });
  /** True while the newest entry's head is not in `audit/seal.json`. */
  let unsigned = false;
  let { modelConfig, connectors } = recorded;

  const signHead = async (): Promise<Result<AuditHead>> => {
    const key = signer;
    if (key === undefined) return err(LOCKED);
    const head = { entries: state.entries, head: state.head.toHex() };
    const at = clock.now().toString();
    const seal = await signSeal(key, { engagementId: store.engagementId, ...head, at });
    if (!seal.ok) return seal;
    const written = await writeAuditSeal(store, sealText(seal.value));
    if (!written.ok) return written;
    unsigned = false;
    return ok(head);
  };

  const appendNow = async (actor: AuditActor, event: AuditEvent): Promise<Result<AuditHead>> => {
    if (signer === undefined) return err(LOCKED);
    const parsed = checkAuditEvent(event, isRecoveryCode);
    if (!parsed.ok) return parsed;
    if (state.entries === 0 && parsed.value.action !== GENESIS_AUDIT_ACTION)
      return err(NOT_GENESIS);
    if (unsigned) {
      const pending = await signHead();
      if (!pending.ok) return pending;
    }
    const entry: AuditEntry = {
      id: AuditEntryId.generate(),
      seq: state.entries,
      prevHash: state.head.toHex(),
      at: clock.now().toString(),
      actor,
      ...parsed.value,
    };
    const row = await store.insert(AUDIT_TABLE, entry);
    if (!row.ok) return row;
    const hash = entryHash(store.engagementId, row.value);
    if (hash === null) return err(MALFORMED_ROW);
    // The row is committed: the chain moves on, and the head is unsigned until a seal is written.
    state.entries += 1;
    state.head = hash;
    unsigned = true;
    if (parsed.value.action === "model.configured") modelConfig = parsed.value.payload.config;
    connectors = connectorsAfter(connectors, parsed.value);
    return signHead();
  };

  let queue: Promise<unknown> = Promise.resolve();
  return {
    created,
    get modelConfig() {
      return modelConfig;
    },
    get connectors() {
      return connectors;
    },
    append(actor, event) {
      const next = queue.then(() => appendNow(actor, event));
      queue = next.catch(() => undefined);
      return next;
    },
  };
}

/**
 * Starts the audit log of a new engagement (`aa init`, P1-T6), before anything else is stored:
 * appends its creation and writes the first seal. Refused with USER_CONFLICT when the store holds
 * any audit entry, a seal or the engagement row, so an engagement whose log was deleted cannot
 * start a fresh one; unlock and repair paths never call it. If the seal cannot be written the log
 * stays unsealed, which every later open refuses as tampered: `aa init` must write the first seal
 * before the engagement counts as created, and clean up otherwise.
 */
export async function createAuditLog(input: CreateAuditLogInput): Promise<Result<AuditLog>> {
  const opened = await openSigner(input);
  if (!opened.ok) return opened;
  const { store } = input;
  const rows = store.sealedRows(AUDIT_TABLE, "seq");
  if (!rows.ok) return rows;
  const seal = await store.readSeal();
  if (!seal.ok && seal.error.code !== "SECURITY_TAMPER_DETECTED") return seal;
  if (rows.value.length > 0 || !seal.ok || seal.value !== null) return err(EXISTS);
  const engagement = await store.get(ENGAGEMENT_TABLE, store.engagementId);
  if (!engagement.ok) return engagement;
  if (engagement.value !== null) return err(EXISTS);
  const state: ChainState = { entries: 0, head: genesisHash(store.engagementId) };
  const log = auditWriter(input, opened.value, state, input.genesis.payload, {
    modelConfig: null,
    connectors: NO_CONNECTORS,
  });
  const created = await log.append(input.actor, input.genesis);
  return created.ok ? ok(log) : created;
}

/**
 * Opens an engagement's audit log for appending: opens the signing key from its record under DK
 * and checks the stored chain against `audit/seal.json` (recover.ts). A tampered log, a missing
 * seal included, is SECURITY_TAMPER_DETECTED. The unsigned tail a crash can leave is signed again
 * after it is authenticated with DK, recording an `audit.resealed` event that names the head
 * signed before. When the last session closed cleanly, its `engagement.locked` entry recorded a
 * digest of the stored rows, and the rows must still match it (rows.ts, issue #102): a row
 * replayed, rolled back or deleted while the engagement was locked is SECURITY_TAMPER_DETECTED.
 * The signing key is dropped when the session locks; appends are then USER_ENGAGEMENT_LOCKED.
 */
export async function openAuditLog(input: OpenAuditLogInput): Promise<Result<AuditLog>> {
  const opened = await openSigner(input);
  if (!opened.ok) return opened;
  const loaded = await loadChain(input.store, opened.value);
  if (!loaded.ok) return loaded;
  const { lockedRows } = loaded.value;
  if (lockedRows !== null) {
    const rows = checkRows(input.store, lockedRows);
    if (!rows.ok) return rows;
  }
  const { state, created } = loaded.value;
  const log = auditWriter(input, opened.value, state, created, loaded.value);
  const { recovery } = loaded.value;
  if (recovery !== null) {
    const resealed = await log.append("system", recovery);
    if (!resealed.ok) return resealed;
  }
  return ok(log);
}

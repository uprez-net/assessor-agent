import { mkdir, rm, writeFile } from "node:fs/promises";
import type { AuditEvent, AuditSigningKeyRecord, EngagementId } from "@aa/core";
import { createAuditSigningKey, type EngagementSession } from "@aa/crypto";
import { type EngagementStore, openStore } from "@aa/store";
import { newSession, tempDataRoot, unwrap } from "@aa/store/testing";
import {
  type AuditLog,
  createAuditLog,
  type GenesisAuditEvent,
  openAuditLog,
  verifyAuditLog,
} from "#src/index.ts";

/**
 * `@aa/audit/testing`: synthetic audited engagements for tests (test code only). Every event is
 * synthetic (guardrail 6).
 */
export { errorCode, rawSql, unwrap } from "@aa/store/testing";

/**
 * `log` with its `append` replaced and every other member read from `log` itself, through
 * getters, so `modelConfig` still follows the log's appends. Test fakes that stand in for one
 * call use it, so a new `AuditLog` member is added here once, not to every fake (#122).
 */
export function wrapLog(log: AuditLog, append: AuditLog["append"]): AuditLog {
  return {
    append,
    get created() {
      return log.created;
    },
    get modelConfig() {
      return log.modelConfig;
    },
    get connectors() {
      return log.connectors;
    },
  };
}

export const CREATED: GenesisAuditEvent = {
  action: "engagement.created",
  payload: {
    name: "Synthetic Pty Ltd",
    classification: "P",
    ismVersion: "2026.12",
    endpoint: "http://127.0.0.1:8080/v1",
    insecureLan: false,
  },
};

/** The n-th synthetic event after the creation: unlocks and locks, alternating. */
export const laterEvent = (n: number): AuditEvent =>
  n % 2 === 0
    ? { action: "engagement.unlocked", payload: { via: "passphrase" } }
    : { action: "engagement.locked", payload: { reason: n % 3 === 0 ? "idle" : "manual" } };

/** One engagement with an open store and its audit signing key, before its log exists. */
export interface NewEngagement {
  readonly dataRoot: string;
  readonly engagementId: EngagementId;
  readonly session: EngagementSession;
  readonly store: EngagementStore;
  readonly signingKey: AuditSigningKeyRecord;
  readonly publicKey: Uint8Array<ArrayBuffer>;
  readonly databasePath: string;
  readonly sealPath: string;
  /** Opens the log over the same store, as the next unlock would. */
  reopen(): ReturnType<typeof openAuditLog>;
}

/** The same engagement with its log started. */
export interface AuditedEngagement extends NewEngagement {
  readonly log: AuditLog;
}

/**
 * A new engagement with no audit log yet. By default it gets a data root of its own, removed
 * when the calling test's scope ends; pass `dataRoot` to keep it longer.
 */
export async function newEngagement(dataRoot?: string): Promise<NewEngagement> {
  const session = await newSession();
  dataRoot ??= await tempDataRoot();
  const store = unwrap(await openStore(dataRoot, session));
  const root = unwrap(session.rootKey());
  const { record, signer } = unwrap(await createAuditSigningKey(root, session.engagementId));
  return {
    dataRoot,
    engagementId: session.engagementId,
    session,
    store,
    signingKey: record,
    publicKey: signer.publicKey,
    databasePath: store.paths.database,
    sealPath: store.paths.seal,
    reopen: () => openAuditLog({ store, session, signingKey: record }),
  };
}

/**
 * A new engagement whose log holds `entries` entries (at least 1): its creation, then synthetic
 * events. `dataRoot` as for `newEngagement`.
 */
export async function auditedEngagement(
  entries = 1,
  dataRoot?: string,
): Promise<AuditedEngagement> {
  const engagement = await newEngagement(dataRoot);
  const { store, session, signingKey } = engagement;
  const input = { store, session, signingKey, actor: "assessor" as const, genesis: CREATED };
  const log = unwrap(await createAuditLog(input));
  for (let n = 1; n < entries; n++) unwrap(await log.append("system", laterEvent(n)));
  return { ...engagement, log };
}

/**
 * Opens the store of an audited engagement again after it was closed (for an edit on disk in
 * between), and opens its log over it.
 */
export async function openAgain(audited: AuditedEngagement) {
  const store = unwrap(await openStore(audited.dataRoot, audited.session));
  const log = await openAuditLog({
    store,
    session: audited.session,
    signingKey: audited.signingKey,
  });
  return { store, log };
}

/** The engagement's log verified offline, with its public key pinned. */
export const verified = async (engagement: NewEngagement) =>
  unwrap(
    await verifyAuditLog(engagement.dataRoot, engagement.engagementId, {
      publicKey: engagement.publicKey,
    }),
  );

/**
 * Makes every seal write fail (INTERNAL_IO) until the returned function is called: a folder in
 * place of the seal's `.partial` file cannot be cleared, whoever runs the test.
 */
export async function blockSealWrites(engagement: { sealPath: string }) {
  const partial = `${engagement.sealPath}.partial`;
  await mkdir(partial);
  await writeFile(`${partial}/blocked`, "");
  return () => rm(partial, { recursive: true, force: true });
}

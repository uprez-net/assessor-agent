import {
  checkDestructionRecord,
  destructionRecordText,
  signDestructionRecord,
  verifyAuditLog,
} from "@aa/audit";
import {
  type AaError,
  type AaErrorCode,
  aaError,
  andThen,
  Connector,
  type DestroyReport,
  type DestructionRecord,
  EngagementId,
  err,
  fromPromise,
  isKeychainUnavailable,
  type KeyStorePort,
  ok,
  type Result,
} from "@aa/core";
import {
  type AuditSigner,
  auditKeyPinEntryName,
  connectorKeyEntryName,
  kekEntryName,
} from "@aa/crypto";
import {
  destructionRecordPath,
  type EngagementPaths,
  engagementPaths,
  readDestructionRecord,
  readManifest,
  removeDestructionRecord,
  removeEngagementFolder,
  setAsideManifest,
  shredManifest,
  writeDestructionRecord,
} from "@aa/store";
import { type LoadedManifest, loadManifest } from "#src/engagement/manifest.ts";
import { readPinnedAuditKey } from "#src/engagement/pin.ts";
import { type EngagementDeps, type UnlockedKeys, unlockKeys } from "#src/engagement/session.ts";
import { auditSigner } from "#src/engagement/signer.ts";

const UNFINISHED =
  "The engagement is past the point of no return and its destruction record is kept, but erasing it did not finish: run aa destroy again (with --public-key and the key aa init printed, where no OS keychain pins it)";
const unfinished = (cause: AaError) => aaError("INTERNAL_IO", UNFINISHED, cause);
const notSetAside = (cause: AaError) =>
  aaError(
    "INTERNAL_IO",
    "Not destroyed: engagement.toml could not be set aside, so the record was withdrawn; the passphrase and the recovery code still unlock it (the OS keychain may no longer)",
    cause,
  );
const notWithdrawn = (cause: AaError) =>
  aaError(
    "INTERNAL_IO",
    "Not destroyed, and the destruction record could not be withdrawn: it is still kept next to the live engagement, and the next aa unlock removes it; the passphrase and the recovery code still unlock the engagement (the OS keychain may no longer)",
    cause,
  );
const OTHER_RECORD = aaError(
  "SECURITY_TAMPER_DETECTED",
  "The destruction record is another engagement's",
);
const NO_TRUSTED_KEY = aaError(
  "USER_INVALID_ARGUMENT",
  "A destruction record is kept for this engagement, but no audit key is pinned in the OS keychain to check it against: pass --public-key with the key aa init printed to finish the erase",
);
const OTHER_PUBLIC_KEY = aaError(
  "USER_INVALID_ARGUMENT",
  "--public-key is not this engagement's audit public key",
);
const auditWarning = (status: string) =>
  `aa: warning: the audit log was ${status} when the engagement was destroyed; the destruction record says so\n`;

/** Load errors a destroy past its point of no return leaves: no manifest, or one that is shredded. */
const PAST_NO_RETURN: ReadonlySet<AaErrorCode> = new Set(["USER_NOT_FOUND", "SECURITY_REFUSED"]);

/** A keychain call that did its job, or found no keychain to do it in (headless Linux). */
const keychainDone = (result: Result<unknown>): Result<void> =>
  result.ok || isKeychainUnavailable(result.error) ? ok(undefined) : result;

/** `aa destroy`'s options: the secret to unlock with, and the trusted audit key if given. */
export interface DestroyOptions {
  readonly recovery: boolean;
  /** `--public-key`: what a re-run checks the kept record against where nothing is pinned. */
  readonly publicKey: Uint8Array | undefined;
}

/**
 * The audit log's state, as verify finds it against the engagement's own key, signed. A
 * `--public-key` that is not that key is refused before anything is written.
 */
async function signRecord(
  dataRoot: string,
  { manifest }: LoadedManifest,
  keys: UnlockedKeys,
  given: Uint8Array | undefined,
  deps: EngagementDeps,
): Promise<Result<{ record: DestructionRecord; signer: AuditSigner }>> {
  const signer = await auditSigner(manifest, keys.session);
  if (!signer.ok) return signer;
  const publicKey = signer.value.publicKey;
  if (given !== undefined && given.toHex() !== publicKey.toHex()) return err(OTHER_PUBLIC_KEY);
  const audit = await verifyAuditLog(dataRoot, manifest.id, { publicKey });
  if (!audit.ok) return audit;
  const record = await signDestructionRecord(signer.value, {
    engagementId: manifest.id,
    destroyedAt: deps.clock.now().toString(),
    auditStatus: audit.value.status,
    auditEntries: audit.value.entries,
    auditHead: audit.value.head,
  });
  return record.ok ? ok({ record: record.value, signer: signer.value }) : record;
}

/** Writes the record and reads it back: nothing is erased unless the kept copy verifies. */
async function keepRecord(
  dataRoot: string,
  record: DestructionRecord,
  publicKey: Uint8Array,
): Promise<Result<string>> {
  const path = await writeDestructionRecord(
    dataRoot,
    record.engagementId,
    destructionRecordText(record),
  );
  if (!path.ok) return path;
  const text = await readDestructionRecord(dataRoot, record.engagementId);
  if (!text.ok) return text;
  const checked = await checkDestructionRecord(text.value ?? "", publicKey);
  return checked.ok ? path : checked;
}

/** Deletes the KEK from the OS keychain; done when there is none, or no keychain. */
const eraseKek = async (id: EngagementId, keyStore: KeyStorePort): Promise<Result<void>> =>
  keychainDone(await keyStore.delete(kekEntryName(id)));

type ConnectorKeysErased = Pick<DestroyReport, "connectorKeysRemoved" | "connectorsUnsure">;

/**
 * Deletes every connector's key from the OS keychain (Amendment A8), trying each one even after
 * another failed. Unlike the KEK, such a key still opens the client's system, so a keychain that
 * could not be reached is told apart from one that held no key.
 */
async function eraseConnectorKeys(
  id: EngagementId,
  keyStore: KeyStorePort,
): Promise<Result<ConnectorKeysErased>> {
  const connectorKeysRemoved: Connector[] = [];
  let connectorsUnsure = false;
  let failure: Result<never> | undefined;
  for (const connector of Connector.options) {
    const deleting = keyStore.delete(connectorKeyEntryName(id, connector));
    const deleted = andThen(await fromPromise(deleting), (result) => result);
    if (deleted.ok) {
      if (deleted.value) connectorKeysRemoved.push(connector);
    } else if (isKeychainUnavailable(deleted.error)) connectorsUnsure = true;
    else failure = deleted;
  }
  return failure ?? ok({ connectorKeysRemoved, connectorsUnsure });
}

/**
 * Everything after the point of no return but erasing the KEK, whose result is `kek` and without
 * which the manifest is not shredded. Each step is safe to repeat, so a re-run finishes what
 * a failure or a crash left: the connectors' keys, whatever fails after them; the manifest set
 * aside (and one still at its usual name); the folder; and last the pinned public key, which a
 * re-run checks the record against.
 */
async function finishErase(
  id: EngagementId,
  paths: EngagementPaths,
  kek: Result<void>,
  deps: EngagementDeps,
): Promise<Result<ConnectorKeysErased>> {
  const connectors = await eraseConnectorKeys(id, deps.keyStore);
  const shredded = kek.ok ? await shredManifest(paths) : kek;
  const removed = shredded.ok ? await removeEngagementFolder(paths) : shredded;
  const disconnected = removed.ok ? connectors : removed;
  const unpinned = disconnected.ok
    ? keychainDone(await deps.keyStore.delete(auditKeyPinEntryName(id)))
    : disconnected;
  return unpinned.ok ? connectors : err(unfinished(unpinned.error));
}

/**
 * The record an earlier destroy kept, checked against every trusted copy of the audit key: the
 * one pinned in the keychain and `--public-key`. A record that only verifies with the key it
 * names proves nothing (anyone can sign one), so with neither it is refused, and so is a pin that
 * could not be read (fail closed): only "no keychain here" or "no entry" count as no pin.
 */
async function keptRecord(
  text: string,
  engagementId: EngagementId,
  given: Uint8Array | undefined,
  keyStore: KeyStorePort,
): Promise<Result<DestructionRecord>> {
  const pinned = await readPinnedAuditKey(keyStore, engagementId, { failClosed: true });
  if (!pinned.ok) return pinned;
  let record: Result<DestructionRecord> = err(NO_TRUSTED_KEY);
  for (const key of [pinned.value, given]) {
    if (key === undefined) continue;
    record = await checkDestructionRecord(text, key);
    if (!record.ok) return record;
  }
  if (!record.ok) return record;
  return record.value.engagementId === engagementId ? record : err(OTHER_RECORD);
}

/**
 * True when no live manifest is left at `engagement.toml`: none (shredded, or set aside to
 * `engagement.toml.destroying`), or one that is all zeros (overwritten by an earlier destroy that
 * stopped before its unlink). A manifest that merely does not parse is not erased: that is a
 * broken engagement, which no destruction record, however valid, may erase without a secret.
 */
async function manifestErased(paths: EngagementPaths): Promise<Result<boolean>> {
  const text = await readManifest(paths);
  if (!text.ok) return text;
  return ok(text.value === null || /^\0*$/.test(text.value));
}

/**
 * An engagement past the point of no return: no live manifest left (set aside, shredded or all
 * zeros) and a destruction record kept that verifies against a trusted copy of the audit key.
 * Finishes the erase with no secret. Null when there is no record, or a manifest is still there,
 * so the engagement is unknown or simply broken, and the load error stands.
 */
async function finishEarlierDestroy(
  dataRoot: string,
  engagementId: string,
  given: Uint8Array | undefined,
  deps: EngagementDeps,
): Promise<Result<DestroyReport> | null> {
  const id = EngagementId.safeParse(engagementId);
  const paths = engagementPaths(dataRoot, engagementId);
  const recordPath = destructionRecordPath(dataRoot, engagementId);
  if (!id.success || !paths.ok || !recordPath.ok) return null;
  const text = await readDestructionRecord(dataRoot, id.data);
  if (!text.ok || text.value === null) return text.ok ? null : text;
  const erased = await manifestErased(paths.value);
  if (!erased.ok || !erased.value) return erased.ok ? null : erased;
  const record = await keptRecord(text.value, id.data, given, deps.keyStore);
  if (!record.ok) return record;
  // The KEK again: the earlier run may have stopped before or while erasing it.
  const kek = await eraseKek(id.data, deps.keyStore);
  const finished = await finishErase(id.data, paths.value, kek, deps);
  if (!finished.ok) return finished;
  const report = { recordPath: recordPath.value, record: record.value, ...finished.value };
  return ok({ ...report, connectorsUnsure: true });
}

/**
 * Erases an unlocked engagement. The record is kept and verified first. Then the KEK is deleted
 * and the manifest set aside: if either fails, the manifest is still intact, so the record is
 * withdrawn. Setting the manifest aside is the point of no return; after it, the record stays and
 * any failure is for a re-run to finish.
 */
async function destroyUnlocked(
  dataRoot: string,
  loaded: LoadedManifest,
  keys: UnlockedKeys,
  given: Uint8Array | undefined,
  deps: EngagementDeps,
): Promise<Result<DestroyReport>> {
  const { manifest, paths } = loaded;
  const signed = await signRecord(dataRoot, loaded, keys, given, deps);
  if (!signed.ok) return signed;
  const { record, signer } = signed.value;
  const recordPath = await keepRecord(dataRoot, record, signer.publicKey);
  if (!recordPath.ok) return recordPath;
  const kek = await eraseKek(manifest.id, deps.keyStore);
  const setAside = kek.ok ? await setAsideManifest(paths) : kek;
  if (!setAside.ok) {
    const withdrawn = await removeDestructionRecord(dataRoot, manifest.id);
    if (!withdrawn.ok) return err(notWithdrawn(setAside.error));
    return kek.ok ? err(notSetAside(setAside.error)) : setAside;
  }
  const finished = await finishErase(manifest.id, paths, kek, deps);
  if (!finished.ok) return finished;
  if (record.auditStatus !== "intact") deps.warn(auditWarning(record.auditStatus));
  return ok({ recordPath: recordPath.value, record, ...finished.value });
}

/**
 * `aa destroy` (SR-13; BUILD-SPEC, Runtime rules): after the passphrase or the recovery code has
 * unlocked the engagement (never the keychain alone, since this cannot be undone), signs a
 * destruction record with its audit key and keeps it outside the folder, erases the KEK and the
 * manifest that holds every other wrap of the data key (crypto-shredding on this device), then
 * removes the files. Copies of `engagement.toml` made before (backups, snapshots, old SSD blocks)
 * are out of its reach: with the passphrase or the recovery code they still open any surviving
 * copy of the data. Once past the point of no return the record is never withdrawn, and a run
 * on an engagement whose manifest is set aside, shredded or zeroed finishes the erase when the
 * kept record verifies against the pinned audit key or `--public-key`.
 */
export async function destroyEngagement(
  dataRoot: string,
  engagementId: string,
  options: DestroyOptions,
  deps: EngagementDeps,
): Promise<Result<DestroyReport>> {
  const { recovery, publicKey } = options;
  const loaded = await loadManifest(dataRoot, engagementId);
  if (!loaded.ok) {
    const earlier = PAST_NO_RETURN.has(loaded.error.code)
      ? await finishEarlierDestroy(dataRoot, engagementId, publicKey, deps)
      : null;
    return earlier ?? loaded;
  }
  const keys = await unlockKeys(loaded.value.manifest, recovery ? "recovery" : "passphrase", deps);
  if (!keys.ok) return keys;
  try {
    return await destroyUnlocked(dataRoot, loaded.value, keys.value, publicKey, deps);
  } finally {
    keys.value.session.lock();
  }
}

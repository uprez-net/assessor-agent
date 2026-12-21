import {
  type AaError,
  ARGON2ID_PARAMS,
  type Argon2idParams,
  aaError,
  EngagementId,
  type EngagementKeyWraps,
  err,
  isKeychainUnavailable,
  KEY_WRAPS_FORMAT_VERSION,
  type KeyStorePort,
  MIN_PASSPHRASE_LENGTH,
  map,
  ok,
  type Result,
} from "@aa/core";
import { type AeadKey, importAeadKey } from "#src/aead.ts";
import { ARGON2_SALT_BYTES, derivePassphraseKey } from "#src/argon2.ts";
import { type EngagementSession, openSession } from "#src/engagement-session.ts";
import { importRootKey } from "#src/kdf.ts";
import { KEY_BYTES } from "#src/key-material.ts";
import { importAndWipe, wrapDataKey } from "#src/key-wrap.ts";
import { kekEntryName } from "#src/keychain.ts";
import { randomBytes } from "#src/random.ts";
import { formatRecoveryCode } from "#src/recovery-code.ts";
import { zeroise } from "#src/zeroise.ts";

/**
 * Argon2id from passphrase to wrapping key. Internal: the exported entry points always use
 * `derivePassphraseKey`, and only tests reach the `...With` variants that take another one, so
 * product code cannot swap out Argon2id or its cost floor. Not exported from the package.
 */
export type PassphraseKdf = (
  passphrase: string,
  salt: Uint8Array<ArrayBuffer>,
  params: Argon2idParams,
) => Promise<Result<AeadKey>>;

/** What the key hierarchy needs from outside: the OS keychain. Nothing else is read from it. */
export interface KeyHierarchyDeps {
  readonly keyStore: KeyStorePort;
}

export { MIN_PASSPHRASE_LENGTH };

export const BAD_ENGAGEMENT_ID = aaError("USER_INVALID_ARGUMENT", "Engagement id is invalid");
const SHORT_PASSPHRASE = aaError(
  "USER_INVALID_ARGUMENT",
  `Passphrase must have at least ${MIN_PASSPHRASE_LENGTH} characters`,
);
const KEK_EXISTS = aaError(
  "USER_CONFLICT",
  "The keychain already holds a key for this engagement; it is not replaced",
);

export interface NewEngagementKeysRequest {
  readonly engagementId: EngagementId;
  readonly passphrase: string;
  /** Make the optional recovery wrap; on unless set to false (the spec recommends it). */
  readonly recovery?: boolean;
}

export interface NewEngagementKeys {
  /** For `engagement.toml`. */
  readonly wraps: EngagementKeyWraps;
  /** Shown to the assessor once, never stored; absent when `recovery` was false. */
  readonly recoveryCode?: string;
  /** Why there is no keychain wrap (headless fallback); absent when the KEK is in the keychain. */
  readonly keychainError?: AaError;
  readonly session: EngagementSession;
}

async function recoveryWrap(dataKey: Uint8Array<ArrayBuffer>, engagementId: EngagementId) {
  const recoveryKey = randomBytes(KEY_BYTES);
  const code = formatRecoveryCode(recoveryKey);
  const key = await importAndWipe(recoveryKey, importAeadKey);
  if (!key.ok) return key;
  const wrapped = await wrapDataKey(key.value, dataKey, engagementId, "recovery");
  return map(wrapped, (sealed) => ({ code, sealed }));
}

/** The keychain wrap, or why there is none (the keychain is unavailable: headless Linux). */
type KeychainOutcome = { readonly sealed: string } | { readonly unavailable: AaError };

/**
 * Removes a KEK that create stored but cannot use, so no orphan entry is left behind. Never
 * throws: a delete that throws comes back as an error, like one that returns an error.
 */
async function dropKek(keyStore: KeyStorePort, engagementId: EngagementId): Promise<Result<void>> {
  try {
    const deleted = await keyStore.delete(kekEntryName(engagementId));
    return deleted.ok ? ok(undefined) : deleted;
  } catch (cause) {
    return err(aaError("INTERNAL_UNEXPECTED", "Deleting the keychain entry threw", cause));
  }
}

/**
 * `original`, reported with a failed delete when there was one: the delete never hides the error
 * that made create drop the KEK, and the assessor learns the keychain may still hold it.
 */
function withDropFailure(original: AaError, dropped: Result<void>): Result<never> {
  if (dropped.ok) return err(original);
  const message = `${original.message}; removing the unused key from the keychain also failed`;
  return err(aaError(original.code, message, { original, delete: dropped.error }));
}

/** Stores `kek` and wraps DK under it; an unavailable keychain is an outcome, not an error. */
async function storeAndWrap(
  kek: Uint8Array<ArrayBuffer>,
  dataKey: Uint8Array<ArrayBuffer>,
  engagementId: EngagementId,
  keyStore: KeyStorePort,
): Promise<Result<KeychainOutcome>> {
  const stored = await keyStore.set(kekEntryName(engagementId), kek.toBase64());
  if (!stored.ok && isKeychainUnavailable(stored.error)) return ok({ unavailable: stored.error });
  if (!stored.ok) return stored;
  const key = await importAndWipe(kek, importAeadKey);
  const wrapped = key.ok ? await wrapDataKey(key.value, dataKey, engagementId, "keychain") : key;
  return map(wrapped, (sealed) => ({ sealed }));
}

/**
 * A fresh KEK in the keychain and DK wrapped under it. An unavailable keychain is an outcome, not
 * an error; any other failure from the `set` call on deletes the entry again (it may exist) and is
 * returned, and a programmer error is thrown on after the delete. The KEK's base64 text, like
 * every JavaScript string, cannot be zeroised and lives until collected.
 */
async function keychainWrap(
  dataKey: Uint8Array<ArrayBuffer>,
  engagementId: EngagementId,
  keyStore: KeyStorePort,
): Promise<Result<KeychainOutcome>> {
  const kek = randomBytes(KEY_BYTES);
  let outcome: Result<KeychainOutcome>;
  try {
    outcome = await storeAndWrap(kek, dataKey, engagementId, keyStore);
  } catch (thrown) {
    await dropKek(keyStore, engagementId);
    throw thrown;
  } finally {
    zeroise(kek);
  }
  if (outcome.ok) return outcome;
  return withDropFailure(outcome.error, await dropKek(keyStore, engagementId));
}

/**
 * Whether the keychain may be written: USER_CONFLICT when it already holds this engagement's KEK
 * (never replace it), and `unavailable` when it cannot be read (headless Linux), so the keychain
 * wrap is skipped rather than risk replacing a KEK that could not be seen.
 */
async function keychainWritable(
  engagementId: EngagementId,
  keyStore: KeyStorePort,
): Promise<Result<{ readonly unavailable?: AaError }>> {
  const existing = await keyStore.get(kekEntryName(engagementId));
  if (!existing.ok) {
    return isKeychainUnavailable(existing.error) ? ok({ unavailable: existing.error }) : existing;
  }
  return existing.value === null ? ok({}) : err(KEK_EXISTS);
}

/** The create request, read once: a getter cannot answer one check and then hand over another. */
interface ReadRequest {
  readonly engagementId: EngagementId;
  readonly passphrase: string;
  readonly recovery: boolean;
}

async function wrapNewDataKey(
  request: ReadRequest,
  keychain: KeyStorePort | AaError,
  kdf: PassphraseKdf,
  dataKey: Uint8Array<ArrayBuffer>,
): Promise<Result<NewEngagementKeys>> {
  const { engagementId } = request;
  const salt = randomBytes(ARGON2_SALT_BYTES);
  const passphraseKey = await kdf(request.passphrase, salt, ARGON2ID_PARAMS);
  if (!passphraseKey.ok) return passphraseKey;
  const passphrase = await wrapDataKey(passphraseKey.value, dataKey, engagementId, "passphrase");
  if (!passphrase.ok) return passphrase;
  const recovery = request.recovery ? await recoveryWrap(dataKey, engagementId) : undefined;
  if (recovery && !recovery.ok) return recovery;
  const root = await importRootKey(dataKey);
  if (!root.ok) return root;
  const wrapped =
    "code" in keychain
      ? ok({ unavailable: keychain })
      : await keychainWrap(dataKey, engagementId, keychain);
  if (!wrapped.ok) return wrapped;
  const outcome: KeychainOutcome = wrapped.value;
  const wraps: EngagementKeyWraps = {
    formatVersion: KEY_WRAPS_FORMAT_VERSION,
    ...("sealed" in outcome ? { keychain: outcome.sealed } : {}),
    passphrase: {
      argon2id: { ...ARGON2ID_PARAMS },
      salt: salt.toBase64(),
      sealed: passphrase.value,
    },
    ...(recovery ? { recovery: recovery.value.sealed } : {}),
  };
  return ok({
    wraps,
    ...(recovery ? { recoveryCode: recovery.value.code } : {}),
    ...("unavailable" in outcome ? { keychainError: outcome.unavailable } : {}),
    session: openSession(engagementId, root.value),
  });
}

/**
 * `createEngagementKeys` with the passphrase KDF given. Internal, for tests only: the package
 * index does not export it.
 */
export async function createEngagementKeysWith(
  request: NewEngagementKeysRequest,
  deps: KeyHierarchyDeps,
  kdf: PassphraseKdf,
): Promise<Result<NewEngagementKeys>> {
  const { engagementId, passphrase, recovery } = request;
  const read: ReadRequest = { engagementId, passphrase, recovery: recovery !== false };
  if (!EngagementId.safeParse(read.engagementId).success) return err(BAD_ENGAGEMENT_ID);
  if (typeof read.passphrase !== "string") return err(SHORT_PASSPHRASE);
  if ([...read.passphrase.normalize("NFC")].length < MIN_PASSPHRASE_LENGTH) {
    return err(SHORT_PASSPHRASE);
  }
  const writable = await keychainWritable(read.engagementId, deps.keyStore);
  if (!writable.ok) return writable;
  const keychain = writable.value.unavailable ?? deps.keyStore;
  const dataKey = randomBytes(KEY_BYTES);
  try {
    return await wrapNewDataKey(read, keychain, kdf, dataKey);
  } finally {
    zeroise(dataKey);
  }
}

/**
 * Creates an engagement's data key (DK) and wraps it under the passphrase key (Argon2id at the
 * spec's cost, always `derivePassphraseKey`), a recovery key and a keychain KEK (BUILD-SPEC, Key
 * hierarchy). When the keychain cannot be read or written (headless Linux), the KEK wrap is
 * skipped and `keychainError` says why; the passphrase wrap is always made, so a broken keychain
 * never loses data. An id whose KEK is already in the keychain is USER_CONFLICT, so a live engagement's KEK
 * is never replaced. The request is read once. DK's bytes are zeroised before this returns; the
 * returned session holds DK only as a non-extractable key. Only `deps.keyStore` is read from
 * `deps`.
 */
export function createEngagementKeys(
  request: NewEngagementKeysRequest,
  deps: KeyHierarchyDeps,
): Promise<Result<NewEngagementKeys>> {
  return createEngagementKeysWith(request, { keyStore: deps.keyStore }, derivePassphraseKey);
}

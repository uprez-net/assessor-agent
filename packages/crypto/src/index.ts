/**
 * @aa/crypto: the crypto primitives of BUILD-SPEC, Data security (P1-T1), and the file, token
 * and vector formats built on them (P1-T3). Keys are opaque, non-extractable `CryptoKey`s behind
 * branded types; failures come back as `Result`. Internal building blocks (raw AES-GCM with a
 * chosen nonce, raw HKDF, raw Argon2id, the unencrypted vector shard codec (only its sign-code
 * computation, which the vector index needs in memory, is exported) and the key-hierarchy
 * variants that take another passphrase KDF) are not exported, so product code cannot bypass
 * nonces, labels, the Argon2id cost floor or encryption.
 */
export { type AssociatedData, type ColumnContext, columnAssociatedData } from "#src/ad.ts";
export { type AeadKey, importAeadKey, open, SEALED_VERSION, seal } from "#src/aead.ts";
export { ARGON2_SALT_BYTES, derivePassphraseKey } from "#src/argon2.ts";
export { type AuditSigner, createAuditSigningKey, openAuditSigningKey } from "#src/audit-key.ts";
export {
  BLINDED_TOKEN_CHARS,
  type BlindedToken,
  blindToken,
  deriveIndexKey,
  type IndexKey,
} from "#src/blind.ts";
export { constantTimeEqual } from "#src/compare.ts";
export { SHA256_BYTES, type Sha256, sha256, sha256Digest, sha256Of } from "#src/digest.ts";
export {
  createEngagementKeys,
  type KeyHierarchyDeps,
  MIN_PASSPHRASE_LENGTH,
  type NewEngagementKeys,
  type NewEngagementKeysRequest,
} from "#src/engagement-keys.ts";
export { type EngagementSession, heldUntilLock } from "#src/engagement-session.ts";
export { deriveFileKey, type FileKey } from "#src/file-key.ts";
export {
  aeadKeyLabel,
  deriveAeadKey,
  type HkdfLabel,
  importRootKey,
  type RootKey,
} from "#src/kdf.ts";
export { KEY_BYTES } from "#src/key-material.ts";
export {
  auditKeyPinEntryName,
  bunKeyStore,
  connectorKeyEntryName,
  KEYCHAIN_SERVICE,
  kekEntryName,
  type SecretsApi,
} from "#src/keychain.ts";
export { verifyMinisign } from "#src/minisign.ts";
export { randomBytes } from "#src/random.ts";
export { isRecoveryCode } from "#src/recovery-code.ts";
export { requestSigning } from "#src/request-signing.ts";
export {
  generateSigningKeyPair,
  importSigningKey,
  importVerifyKey,
  SIGNATURE_BYTES,
  type SigningKey,
  type SigningKeyMaterial,
  sign,
  type VerifyKey,
  verify,
} from "#src/sign.ts";
export {
  decryptFileTo,
  encryptFile,
  FILE_CHUNK_BYTES,
  type FileStream,
  type PlaintextSink,
  STREAM_HEADER_BYTES,
} from "#src/stream.ts";
export {
  type UnlockOutcome,
  type UnlockSecret,
  unlockEngagementKeys,
  unlockWithFallback,
} from "#src/unlock-keys.ts";
export {
  openSignCodes,
  openVectorShard,
  type SealedVectorShard,
  sealVectorShard,
} from "#src/vector-seal.ts";
export { type SignCodes, signCodesOf, type VectorShard } from "#src/vector-shard.ts";
export { zeroise } from "#src/zeroise.ts";

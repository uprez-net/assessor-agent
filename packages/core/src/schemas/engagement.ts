import { z } from "zod";
import { Connector } from "#src/constants.ts";
import { AaErrorJson } from "#src/errors.ts";
import { EngagementId } from "#src/ids.ts";
import { EngagementKeyWraps } from "#src/key-wraps.ts";
import {
  AuditPublicKey,
  AuditSignature,
  AuditSigningKeyRecord,
  UnlockMethod,
} from "#src/schemas/audit.ts";
import { AuditVerifyReport } from "#src/schemas/audit-verify.ts";
import { Classification, IsmVersion } from "#src/schemas/ism.ts";
import { ModelEndpointUrl } from "#src/schemas/model-provider.ts";
import { Count, IsoInstant, Sha256Hex } from "#src/schemas/records.ts";

/**
 * An engagement's life on disk (P1-T6, FR-1, SR-13): its plaintext manifest, the record kept
 * after it is destroyed, and the `--json` output of `aa init`, `unlock`, `lock` and `destroy`.
 */

export const ENGAGEMENT_MANIFEST_FORMAT_VERSION = 1;

/**
 * `engagement.toml` (BUILD-SPEC, Engagement folder layout). Every field is on the spec's
 * plaintext list: id, creation time, format version, ISM version, classification, model
 * endpoint, Argon2 parameters and salt, and wrapped keys (the data key's wraps and the audit
 * signing key sealed under it). The engagement's name is the client's, so it is only in the
 * database, encrypted. `aa init` writes this file last: an engagement exists once it does.
 */
export const EngagementManifest = z.strictObject({
  formatVersion: z.literal(ENGAGEMENT_MANIFEST_FORMAT_VERSION),
  id: EngagementId,
  createdAt: IsoInstant,
  classification: Classification,
  ismVersion: IsmVersion,
  /**
   * The local model server's base URL named at `aa init`. This file is plain text, so the value
   * is trusted only once unlock has checked it against the sealed `engagement.created` entry,
   * which also records the `--insecure-lan` choice. The models in force (`aa model set`, hosted
   * providers included; Amendment A1) are kept only in the sealed `model.configured` entries.
   */
  endpoint: ModelEndpointUrl,
  keys: EngagementKeyWraps,
  auditKey: AuditSigningKeyRecord,
});
export type EngagementManifest = z.infer<typeof EngagementManifest>;

export const DESTRUCTION_RECORD_FORMAT_VERSION = 1;

/**
 * The signed record `aa destroy` keeps outside the engagement folder (BUILD-SPEC, Runtime rules;
 * SR-13). It names no client data: the id, when it was destroyed, and the audit log's state just
 * before, as `aa audit verify` found it against the engagement's own key. It is signed with the
 * engagement's audit key, so it checks offline against the public key recorded at `aa init`.
 */
export const DestructionRecord = z.strictObject({
  formatVersion: z.literal(DESTRUCTION_RECORD_FORMAT_VERSION),
  engagementId: EngagementId,
  destroyedAt: IsoInstant,
  auditStatus: AuditVerifyReport.shape.status,
  auditEntries: Count,
  /** The signed head, once the seal's signature verified. */
  auditHead: Sha256Hex.nullable(),
  publicKey: AuditPublicKey,
  signature: AuditSignature,
});
export type DestructionRecord = z.infer<typeof DestructionRecord>;

/** `aa init --json`. The recovery code is in it once, as on the terminal; null if declined. */
export const InitReport = z.strictObject({
  engagementId: EngagementId,
  path: z.string(),
  /** True when the data key is also wrapped under a KEK in the OS keychain. */
  keychain: z.boolean(),
  auditPublicKey: AuditPublicKey,
  auditKeyFingerprint: Sha256Hex,
  /** True when the public key is pinned in the OS keychain for `aa audit verify`. */
  auditKeyPinned: z.boolean(),
  recoveryCode: z.string().nullable(),
});
export type InitReport = z.infer<typeof InitReport>;

/** `aa unlock --json`. */
export const UnlockReport = z.strictObject({
  engagementId: EngagementId,
  via: UnlockMethod,
  /** Why the keychain wrap did not unlock it, when the passphrase did instead. */
  keychainError: AaErrorJson.nullable(),
  /** Audit entries after this session's own (its unlock and its lock). */
  auditEntries: Count.positive(),
});
export type UnlockReport = z.infer<typeof UnlockReport>;

/** `aa lock --json`. */
export const LockReport = z.strictObject({
  engagementId: EngagementId,
  locked: z.literal(true),
});
export type LockReport = z.infer<typeof LockReport>;

/**
 * `aa destroy --json`: where the record was kept, the record, and the connectors whose key this run
 * removed from the OS keychain (Amendment A8). `connectorsUnsure`: the keychain could not be
 * reached, or an earlier run did part of the work, so there may be a key this list lacks.
 */
export const DestroyReport = z.strictObject({
  recordPath: z.string(),
  record: DestructionRecord,
  connectorKeysRemoved: z.array(Connector),
  connectorsUnsure: z.boolean(),
});
export type DestroyReport = z.infer<typeof DestroyReport>;

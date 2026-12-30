import { z } from "zod";

/** RFC 9562 UUID version 7, lowercase only, as produced by `Bun.randomUUIDv7()`. */
const UUID_V7 = /^[0-9a-f]{8}-[0-9a-f]{4}-7[0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/;

/** A UUIDv7 string branded with its id type, so ids of different kinds cannot be swapped. */
export type BrandedId<Name extends string> = string & z.$brand<Name>;
export type IdSchema<Name extends string> = z.core.$ZodBranded<z.ZodString, Name> & {
  generate(): BrandedId<Name>;
};

/**
 * One factory for every id type: a branded zod schema with a `generate()` method.
 * Ids are time-ordered, so ids made in sequence sort in creation order.
 */
export function defineId<const Name extends string>(name: Name): IdSchema<Name> {
  // zod types brand() as a conditional on Name that TypeScript cannot resolve for a generic
  // Name; for any string literal it resolves to exactly this branded type.
  const schema = z
    .string()
    .regex(UUID_V7, `${name} must be a lowercase UUIDv7`)
    .brand<Name>() as z.core.$ZodBranded<z.ZodString, Name>;
  return Object.assign(schema, { generate: () => schema.parse(Bun.randomUUIDv7()) });
}

export const EngagementId = defineId("EngagementId");
export type EngagementId = z.infer<typeof EngagementId>;
export const BlobId = defineId("BlobId");
export type BlobId = z.infer<typeof BlobId>;
export const EvidenceFileId = defineId("EvidenceFileId");
export type EvidenceFileId = z.infer<typeof EvidenceFileId>;
export const ChunkId = defineId("ChunkId");
export type ChunkId = z.infer<typeof ChunkId>;
export const IngestAttemptId = defineId("IngestAttemptId");
export type IngestAttemptId = z.infer<typeof IngestAttemptId>;
export const ProposalId = defineId("ProposalId");
export type ProposalId = z.infer<typeof ProposalId>;
export const DecisionId = defineId("DecisionId");
export type DecisionId = z.infer<typeof DecisionId>;
export const ControlDetailsId = defineId("ControlDetailsId");
export type ControlDetailsId = z.infer<typeof ControlDetailsId>;
export const MemoryItemId = defineId("MemoryItemId");
export type MemoryItemId = z.infer<typeof MemoryItemId>;
export const RfiId = defineId("RfiId");
export type RfiId = z.infer<typeof RfiId>;
export const RuleSettingsId = defineId("RuleSettingsId");
export type RuleSettingsId = z.infer<typeof RuleSettingsId>;
export const RuleResultId = defineId("RuleResultId");
export type RuleResultId = z.infer<typeof RuleResultId>;
export const AuditEntryId = defineId("AuditEntryId");
export type AuditEntryId = z.infer<typeof AuditEntryId>;
export const CollectionId = defineId("CollectionId");
export type CollectionId = z.infer<typeof CollectionId>;
export const ScopeMarkId = defineId("ScopeMarkId");
export type ScopeMarkId = z.infer<typeof ScopeMarkId>;

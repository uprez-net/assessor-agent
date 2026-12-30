import { z } from "zod";
import { PromptVersion } from "#src/ports/llm.ts";
import { RuleId } from "#src/schemas/assessment.ts";
import { DocumentId, EvidenceKind } from "#src/schemas/eval-labels.ts";
import { Classification } from "#src/schemas/ism.ts";
import { Count, PlainDate, Sha256Hex } from "#src/schemas/records.ts";

/**
 * What the deterministic rules (`@aa/rules`, PRD FR-40 to FR-50) report, and the engine record
 * every task's output carries (FR-50). Rule output is client text (paths, quotes, titles): it is
 * shown to the assessor and written only through the store or an export, never logged.
 */

/** A rule's logic version: bumped when a change to the rule could change its output. */
export const RuleVersion = z.int().positive();

/** Output made by a deterministic rule, with no model involved. */
export const RulesEngine = z.strictObject({
  kind: z.literal("rules"),
  ruleId: RuleId,
  version: RuleVersion,
});
export type RulesEngine = z.infer<typeof RulesEngine>;

/** Output made by a model: the model id the server reported and the prompt it was given. */
export const ModelEngine = z.strictObject({
  kind: z.literal("model"),
  model: z.string().min(1).max(200),
  promptVersion: PromptVersion,
});
export type ModelEngine = z.infer<typeof ModelEngine>;

/** Which engine produced a task's output (FR-50). */
export const EngineRecord = z.discriminatedUnion("kind", [RulesEngine, ModelEngine]);
export type EngineRecord = z.infer<typeof EngineRecord>;

/** An exact piece of one evidence file's text, by the file's stored path. */
export const EvidenceQuote = z.strictObject({
  path: z.string().min(1),
  quote: z.string().min(1).max(500),
});
export type EvidenceQuote = z.infer<typeof EvidenceQuote>;

/** A finding's kind: a short kebab-case name, one of its rule's kinds (`duplicate`, `draft`). */
export const FindingKind = z.string().regex(/^[a-z]+(?:-[a-z]+)*$/, "must be kebab-case");

/**
 * One thing a rule found, in the same shape as the pack's finding labels (`RuleFindingLabel`):
 * what it is about (`subject`: a path, document id or control id), the files involved and the
 * exact text it rests on.
 */
export const RuleFinding = z.strictObject({
  ruleId: RuleId,
  kind: FindingKind,
  subject: z.string().min(1).max(200),
  paths: z.array(z.string().min(1)),
  quotes: z.array(EvidenceQuote),
  detail: z.string().min(1).max(300),
});
export type RuleFinding = z.infer<typeof RuleFinding>;

/**
 * One evidence file as the evidence register lists it (FR-40, PRD task 1). The front-page facts
 * (`documentId` to `owner`) are given only where the file states them; `label` is the protective
 * marking the assessor gave the file at ingest; `duplicateOf` names the file it copies.
 */
export const EvidenceRegisterRow = z.strictObject({
  path: z.string().min(1),
  mediaType: z.string().min(1),
  sizeBytes: Count,
  sha256: Sha256Hex,
  label: Classification,
  kind: EvidenceKind.optional(),
  title: z.string().min(1).optional(),
  documentId: DocumentId.optional(),
  version: z.string().min(1).optional(),
  status: z.string().min(1).optional(),
  approved: PlainDate.optional(),
  reviewDue: PlainDate.optional(),
  owner: z.string().min(1).optional(),
  draft: z.boolean(),
  duplicateOf: z.string().min(1).optional(),
});
export type EvidenceRegisterRow = z.infer<typeof EvidenceRegisterRow>;

/**
 * How a task's step ended: done, failed, stopped by the assessor before its end (#302), or not run
 * (a rule whose settings are not given, no model configured, or `--rules-only`).
 */
export const EngineStepStatus = z.enum(["done", "failed", "stopped", "skipped"]);
export type EngineStepStatus = z.infer<typeof EngineStepStatus>;

/**
 * The settings a rule may need beyond the evidence (`RuleInput` in `@aa/rules`). A rule that needs
 * one that is not given is skipped, and the engine record says which (owner's decision, #141).
 */
export const RuleSetting = z.enum([
  "documentSet",
  "coverage",
  "columnMappings",
  "lintRules",
  "rfiLog",
  "interviews",
  "justifications",
]);
export type RuleSetting = z.infer<typeof RuleSetting>;

/**
 * One step of a task in the engine record (FR-50): what ran, which engine, and what it gave.
 * `skippedFor` names the setting a skipped rule needed and was not given.
 */
export const EngineLogRow = z.strictObject({
  step: z.string().min(1).max(100),
  engine: EngineRecord,
  status: EngineStepStatus,
  findings: Count,
  skippedFor: RuleSetting.optional(),
});
export type EngineLogRow = z.infer<typeof EngineLogRow>;

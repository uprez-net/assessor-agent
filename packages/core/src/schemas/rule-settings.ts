import { z } from "zod";
import { plaintextAtRest } from "#src/at-rest.ts";
import { EngagementId, RuleSettingsId } from "#src/ids.ts";
import { NotAssessed, Proposal } from "#src/schemas/agent.ts";
import { RuleId } from "#src/schemas/assessment.ts";
import { ExpectedDocument } from "#src/schemas/eval-labels.ts";
import {
  GapRequestRow,
  HouseStyle,
  InterviewQuestion,
  JustificationRequest,
  RfiLogRow,
} from "#src/schemas/fieldwork.ts";
import { IsmId } from "#src/schemas/ism.ts";
import { LintRuleSet } from "#src/schemas/matrix-lint.ts";
import { Count, PlainDate } from "#src/schemas/records.ts";
import { EngineLogRow, EngineRecord, RuleFinding, RuleSetting } from "#src/schemas/rules.ts";
import { ConfirmedColumnMapping } from "#src/schemas/rules-annex.ts";

/**
 * The engagement's rule settings (P3-T5, issues #134 and #141): what the deterministic rules need
 * beyond the evidence, set by the assessor with `aa rules set` and stored as one row, every field
 * but the id encrypted. A rule whose setting is not given is skipped (`RuleSetting`). The firm's
 * lint rule set and house style are kept per engagement too, so a later change to the firm's files
 * does not change an engagement's output unnoticed.
 */
export const RuleSettings = z.strictObject({
  id: plaintextAtRest(RuleSettingsId),
  /** FR-41: the day the assessment is made. */
  assessmentDate: PlainDate.optional(),
  /** FR-41: the documents the engagement expects. */
  expectedDocuments: z.array(ExpectedDocument).max(1000).optional(),
  /** FR-43: the controls in scope; the classification's baseline when not given. */
  scope: z.array(IsmId).max(5000).optional(),
  /** FR-42: the column mappings the assessor confirmed. */
  columnMappings: z.array(ConfirmedColumnMapping).max(1000).optional(),
  /** FR-48: the firm's lint rule set. */
  lintRules: LintRuleSet.optional(),
  /** FR-47: the firm's house style. */
  houseStyle: HouseStyle.optional(),
  /** FR-46: the open questions for interviews. */
  interviews: z.array(InterviewQuestion).max(5000).optional(),
  /** FR-47: the controls whose justification is to be worded. */
  justifications: z.array(JustificationRequest).max(5000).optional(),
});
export type RuleSettings = z.infer<typeof RuleSettings>;

/** The settings the assessor sets, by name: every field of `RuleSettings` but its id. */
export const RuleSettingName = RuleSettings.keyof().exclude(["id"]);
export type RuleSettingName = z.infer<typeof RuleSettingName>;

/** The settings without their row id, as `aa rules show` prints them. */
export const RuleSettingValues = RuleSettings.omit({ id: true });
export type RuleSettingValues = z.infer<typeof RuleSettingValues>;

/** `aa rules set` and `aa rules show --json`: the settings now, and which the command changed. */
export const RuleSettingsReport = z.strictObject({
  engagementId: EngagementId,
  settings: RuleSettingValues,
  changed: z.array(RuleSettingName),
});
export type RuleSettingsReport = z.infer<typeof RuleSettingsReport>;

/** The commands that run the rules (P3-T5), as the audit log names them. */
export const RulesTask = z.enum(["gaps", "rfi", "map"]);
export type RulesTask = z.infer<typeof RulesTask>;

/** The views an export writes where the assessor points `--out`. */
export const RulesExportFormat = z.enum(["markdown", "xlsx"]);
export type RulesExportFormat = z.infer<typeof RulesExportFormat>;

/** A rule output as `--json` prints it: its rows are the rule's own row schema. */
export const RuleOutputJson = z.strictObject({
  ruleId: RuleId,
  title: z.string().min(1),
  engine: EngineRecord,
  skippedFor: RuleSetting.optional(),
  /** The rule threw; it has no rows or findings (#134). */
  failed: z.literal(true).optional(),
  findings: z.array(RuleFinding),
  rows: z.array(z.unknown()),
});
export type RuleOutputJson = z.infer<typeof RuleOutputJson>;

/**
 * `aa gaps --json` (P3-T5, P5-T4; FR-24, FR-25, FR-50): every rule's output, the requests drafted
 * from the gaps, and the engine record; `exported` when `--out` wrote a view. Without
 * `--rules-only`, `proposals` holds what the agent loop recorded for the controls the requests
 * would resolve, each with its verified citations.
 */
export const GapsReport = z.strictObject({
  engagementId: EngagementId,
  rulesOnly: z.boolean(),
  outputs: z.array(RuleOutputJson),
  requests: z.array(GapRequestRow),
  engineRecord: z.array(EngineLogRow),
  proposals: z.array(Proposal).optional(),
  notAssessed: NotAssessed.optional(),
  exported: RulesExportFormat.optional(),
});
export type GapsReport = z.infer<typeof GapsReport>;

/** `aa rfi --json` (FR-45): the log, the chase list on `asOf`, and how many requests were raised. */
export const RfiReport = z.strictObject({
  engagementId: EngagementId,
  asOf: PlainDate,
  raised: Count,
  log: z.array(RfiLogRow),
  chase: z.array(RuleFinding),
  exported: RulesExportFormat.optional(),
});
export type RfiReport = z.infer<typeof RfiReport>;

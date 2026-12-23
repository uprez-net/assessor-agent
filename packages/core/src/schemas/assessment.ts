import { z } from "zod";

/**
 * The words an IRAP assessment uses for a control's result and for how good its evidence is
 * (BUILD-SPEC Appendix A, from the IRAP assessment framework). Proposals, decisions, rules and
 * the evaluation labels all read these, so each is defined once, here.
 */

/** The outcome of one control, from the assessment framework's list (PRD FR-20). */
export const AssessmentOutcome = z.enum([
  "Effective",
  "Ineffective",
  "Alternate control",
  "Not assessed",
  "Not applicable",
  "No visibility",
  "Not implemented",
]);
export type AssessmentOutcome = z.infer<typeof AssessmentOutcome>;

/**
 * How deep the assessment went, in the IRAP Common Assessment Framework's three degrees. It is
 * one choice for the whole assessment, recorded in the report draft (#225), not one per control.
 */
export const AssessmentDegree = z.enum(["Basic", "Focused", "Comprehensive"]);
export type AssessmentDegree = z.infer<typeof AssessmentDegree>;

/** How strong the evidence behind an outcome is (PRD FR-20, FR-23). */
export const EvidenceQuality = z.enum(["Excellent", "Good", "Fair", "Poor"]);
export type EvidenceQuality = z.infer<typeof EvidenceQuality>;

/** What an assessor did with a proposal (BUILD-SPEC Appendix A `Decision`, FR-30). */
export const DecisionAction = z.enum(["accept", "edit", "reject"]);
export type DecisionAction = z.infer<typeof DecisionAction>;

/** The deterministic rules of the repetitive work, one per requirement (PRD FR-40 to FR-50). */
export const RuleId = z.enum([
  "FR-40",
  "FR-41",
  "FR-42",
  "FR-43",
  "FR-44",
  "FR-45",
  "FR-46",
  "FR-47",
  "FR-48",
  "FR-49",
  "FR-50",
]);
export type RuleId = z.infer<typeof RuleId>;

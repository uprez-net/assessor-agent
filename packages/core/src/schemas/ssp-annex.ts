import { z } from "zod";
import type { AssessmentOutcome } from "#src/schemas/assessment.ts";
import type { Responsibility } from "#src/schemas/control-details.ts";

/**
 * The words of ASD's System Security Plan Annex Template (December 2026), and how ours map onto
 * them (#225). The controls matrix export writes a second sheet in the annex's columns, so an
 * assessor can paste it into ASD's template; matrix lint reads an annex an entity hands over in
 * the same words. The template's own lists, on its "Info" sheet, are copied here exactly.
 */

/** The annex's Responsibility list. */
export const AnnexResponsibility = z.enum([
  "Not Determined",
  "Board / Executive Committee",
  "Chief Information Security Officer",
  "System Owner",
  "Internal Service Provider",
  "External Service Provider",
  "Consumer",
  "Shared",
  "Not Applicable",
]);
export type AnnexResponsibility = z.infer<typeof AnnexResponsibility>;

/** The annex's Implementation Status list: whether the control is in place. */
export const AnnexImplementationStatus = z.enum([
  "Not Determined",
  "Implemented",
  "Not Implemented",
  "Alternative Measures",
  "Not Applicable",
]);
export type AnnexImplementationStatus = z.infer<typeof AnnexImplementationStatus>;

/** The annex's Implementation Source list: who implements the control. */
export const AnnexImplementationSource = z.enum([
  "Not Determined",
  "Self-Implemented",
  "Inherited",
  "Hybrid",
  "Not Applicable",
]);
export type AnnexImplementationSource = z.infer<typeof AnnexImplementationSource>;

/** The annex's Assessment Outcome list: the assessor's finding on the control. */
export const AnnexAssessmentOutcome = z.enum([
  "Not Assessed",
  "Fully Effective",
  "Partially Effective",
  "Not Effective",
  "Insufficient Evidence",
  "Not Applicable",
]);
export type AnnexAssessmentOutcome = z.infer<typeof AnnexAssessmentOutcome>;

/**
 * Our outcome in the annex's words. An alternate control that meets the control's intent is
 * effective; a control not implemented is not effective. Partially Effective has no outcome of
 * ours, so it is never written.
 */
export const ANNEX_OUTCOME: Readonly<Record<AssessmentOutcome, AnnexAssessmentOutcome>> = {
  Effective: "Fully Effective",
  Ineffective: "Not Effective",
  "Alternate control": "Fully Effective",
  "Not assessed": "Not Assessed",
  "Not applicable": "Not Applicable",
  "No visibility": "Insufficient Evidence",
  "Not implemented": "Not Effective",
};

/** Whether the control is in place, as our outcome says: unknown where it saw nothing. */
export const ANNEX_IMPLEMENTATION_STATUS: Readonly<
  Record<AssessmentOutcome, AnnexImplementationStatus>
> = {
  Effective: "Implemented",
  Ineffective: "Implemented",
  "Alternate control": "Alternative Measures",
  "Not assessed": "Not Determined",
  "Not applicable": "Not Applicable",
  "No visibility": "Not Determined",
  "Not implemented": "Not Implemented",
};

/** Who implements the control: the organisation, a provider it inherits from, or both. */
export function annexImplementationSource(
  outcome: AssessmentOutcome,
  responsibility: Responsibility | undefined,
): AnnexImplementationSource {
  if (outcome === "Not applicable") return "Not Applicable";
  if (responsibility === "Organisation") return "Self-Implemented";
  if (responsibility === "Provider") return "Inherited";
  if (responsibility === "Shared") return "Hybrid";
  return "Not Determined";
}

/**
 * Who is responsible, in the annex's roles. Ours does not say which role in the organisation,
 * so the organisation is the System Owner, whom the ISM makes responsible for the system.
 */
export function annexResponsibility(
  outcome: AssessmentOutcome,
  responsibility: Responsibility | undefined,
): AnnexResponsibility {
  if (outcome === "Not applicable") return "Not Applicable";
  if (responsibility === "Organisation") return "System Owner";
  if (responsibility === "Provider") return "External Service Provider";
  if (responsibility === "Shared") return "Shared";
  return "Not Determined";
}

/**
 * An annex outcome read as ours, for matrix lint: Partially Effective has none, since it is
 * neither Effective nor Ineffective in the framework.
 */
export const OUTCOME_OF_ANNEX: Readonly<
  Record<AnnexAssessmentOutcome, AssessmentOutcome | undefined>
> = {
  "Not Assessed": "Not assessed",
  "Fully Effective": "Effective",
  "Partially Effective": undefined,
  "Not Effective": "Ineffective",
  "Insufficient Evidence": "No visibility",
  "Not Applicable": "Not applicable",
};

/** The annex's own outcome a cell names, in any case. */
export const annexOutcomeOf = (cell: string): AnnexAssessmentOutcome | undefined =>
  AnnexAssessmentOutcome.options.find((o) => o.toLowerCase() === cell.trim().toLowerCase());

/**
 * An ISM cyber security principle's id, as the annex's Principles sheet lists them (GOV-01,
 * IDE-02 and so on): a row of an annex, but not a control.
 */
export const isIsmPrincipleId = (text: string): boolean =>
  /^\s*(GOV|IDE|PRO|DET|RES|REC)-\d{2}\s*$/i.test(text);

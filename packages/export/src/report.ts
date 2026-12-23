import { CLASSIFICATION_MARKING, highestClassification } from "@aa/core";
import type { DecidedControls } from "#src/decided.ts";
import { controlOverview, detailedFindings } from "#src/report-findings.ts";
import {
  type ReportDraft,
  type ReportInput,
  type ReportSection,
  section,
  table,
} from "#src/report-model.ts";
import {
  boundary,
  evidenceCollection,
  executiveSummary,
  limitations,
  methodology,
  strengths,
  weaknesses,
} from "#src/report-sections.ts";

/**
 * The IRAP report draft (P6-T2, FR-33, FR-49; #173): sections for the assessor to paste into
 * ASD's IRAP Assessment Report Template V1.0 (2025), in its order and each titled with the
 * template section it feeds, built only from what the assessors decided and recorded (principle
 * P4). A proposal is never read. Every section is marked as a draft until the assessor approves
 * it; what only the assessor can write is a note saying so, never wording made up here.
 */

/** The template the section numbers are those of. */
export const ASD_TEMPLATE = "IRAP Assessment Report Template V1.0 (2025)";

/** The front matter's document details: what the template's front page asks that aa knows. */
function documentDetails(decided: DecidedControls, at: string): ReportSection {
  return section("Front matter: document details", [
    table(
      ["Detail", "Value"],
      [
        ["ISM version", decided.ismVersion],
        ["Control classification", decided.classification],
        ["Template version", ASD_TEMPLATE],
        ["Engagement", decided.engagementId],
        ["Draft built", at],
      ],
    ),
  ]);
}

/** The report draft: its marking, notice and sections, in the template's order. */
export function reportDraft(input: ReportInput): ReportDraft {
  const { decided } = input;
  const label = highestClassification(
    decided.label,
    input.documentsReviewed.map((row) => row.label),
  );
  return {
    marking: CLASSIFICATION_MARKING[label],
    title: "IRAP assessment report: draft sections",
    notice: `DRAFT built by aa at ${input.at} for engagement ${decided.engagementId} from assessor decisions only. No section is approved yet: the assessor reviews, edits and approves each one before it goes into ASD's ${ASD_TEMPLATE}. Section numbers are the template's.`,
    sections: [
      documentDetails(decided, input.at),
      executiveSummary(decided),
      strengths(decided),
      weaknesses(decided),
      methodology(input.degree, input.decided.undecided.length),
      evidenceCollection(input.documentsReviewed),
      boundary(decided),
      limitations(decided),
      controlOverview(decided),
      detailedFindings(decided),
    ],
  };
}

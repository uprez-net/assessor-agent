import {
  AssessmentDegree,
  CLASSIFICATION_MARKING,
  type DocumentsReviewedRow,
  type ExportedText,
  type ExportReport,
  type JustificationRow,
  ok,
  type Result,
} from "@aa/core";
import { exportEngagement } from "@aa/export";
import { documentsReviewed, findSensitive, justificationWording, loadRuleInput } from "@aa/rules";
import { type Command, Option } from "@commander-js/extra-typings";
import { row } from "#src/audit/render.ts";
import { DATA_DIR_HELP, dataRootFrom } from "#src/data-root.ts";
import { type OpenEngagement, withEngagement } from "#src/engagement/session.ts";
import { ENGAGEMENT_HELP, JSON_HELP } from "#src/options.ts";
import { writeResult } from "#src/output.ts";
import type { CommandDeps } from "#src/program.ts";

/** How the plain-text report names each field of exported text. */
const EXPORTED_TEXT_NAMES: Record<ExportedText, string> = {
  justification: "justification",
  implementation: "implementation description",
  provider: "provider name",
  businessDecision: "business-decision rationale",
  remediation: "recommended remediation",
};

/** Plain-text `aa export`: what the matrix holds, where it is kept and whether it left. */
export function renderExportText(report: ExportReport): string {
  const lines = [
    `Built the controls matrix of engagement ${report.engagementId} from assessor decisions\n`,
    row("rows", `${report.rows} decided controls (ISM ${report.ismVersion})`),
  ];
  lines.push(
    row(
      "degree",
      report.degree === undefined
        ? "not given: the report draft asks for it (aa export --degree)"
        : `${report.degree}, stated in the report draft`,
    ),
  );
  if (report.undecided > 0) {
    lines.push(row("left out", `${report.undecided} controls in scope with no decision yet`));
  }
  lines.push(row("marking", CLASSIFICATION_MARKING[report.label]));
  for (const notice of report.redactions) {
    const field = EXPORTED_TEXT_NAMES[notice.field];
    lines.push(row("check", `${notice.ismId}: its ${field} holds a ${notice.what}`));
  }
  if (report.unjustified.length > 0) {
    const ids = report.unjustified.join(", ");
    lines.push(
      row("justify", `${ids}: no written justification; add one with an edit in aa review`),
    );
  }
  lines.push(row("files", report.files.join(", ")));
  lines.push(
    report.written
      ? "  Written in clear to the new folder given with --out; the copies in the engagement stay encrypted.\n"
      : "  Stored encrypted in the engagement. Write them out with: aa export --out <new folder>\n",
  );
  return lines.join("");
}

/** What the report reads from the rules (FR-47, FR-49): the appendix and the house-style wording. */
export async function ruleRows(
  opened: OpenEngagement,
): Promise<Result<{ documents: DocumentsReviewedRow[]; justifications: JustificationRow[] }>> {
  const input = await loadRuleInput(opened.store);
  if (!input.ok) return input;
  const appendix = await documentsReviewed.run(input.value);
  if (!appendix.ok) return appendix;
  const wording = await justificationWording.run(input.value);
  if (!wording.ok) return wording;
  return ok({ documents: [...appendix.value.rows], justifications: [...wording.value.rows] });
}

/** Builds the controls matrix and report draft from the assessor's decisions (`aa export`). */
export async function exportMatrix(
  opened: OpenEngagement,
  deps: CommandDeps,
  {
    partial,
    out,
    degree,
  }: {
    readonly partial: boolean;
    readonly out: string | undefined;
    readonly degree?: AssessmentDegree | undefined;
  },
): Promise<Result<ExportReport>> {
  const rules = await ruleRows(opened);
  if (!rules.ok) return rules;
  return exportEngagement({
    store: opened.store,
    log: opened.log,
    source: deps,
    clock: deps.clock,
    partial,
    out,
    documentsReviewed: rules.value.documents,
    justifications: rules.value.justifications,
    screen: findSensitive,
    degree,
  });
}

/**
 * `aa export --engagement <id> [--partial] [--degree <degree>] [--out <folder>]` (P6-T1, P6-T2;
 * FR-32, FR-33, FR-47,
 * FR-49): builds the controls matrix (XLSX and CSV) and the report draft (DOCX and Markdown) from
 * the assessors' decisions only (principle P4), justifications in the firm's house style and
 * screened for secrets and personal information, and keeps them encrypted in the engagement,
 * recorded as `export.stored`. A control with only a proposal is never a row:
 * while any control in scope is undecided the export is refused (exit 1), unless `--partial`.
 * With `--out`, the stored exports are then written in clear to a new folder, recorded as
 * `export.written`. `--degree` is the assessment's degree in the IRAP Common Assessment
 * Framework's terms, one for the whole assessment, which the report draft states in 6.1 (#225).
 */
export function registerExport(program: Command, deps: CommandDeps): void {
  program
    .command("export")
    .description(
      "build the controls matrix and report draft from assessor decisions; with --out, write them out",
    )
    .requiredOption("--engagement <id>", ENGAGEMENT_HELP)
    .option("--out <folder>", "a new folder for the exports in clear (its parent must exist)")
    .option("--partial", "export the decided controls even though some in scope are undecided")
    .addOption(
      new Option(
        "--degree <degree>",
        "the assessment's degree, stated in the report draft",
      ).choices(AssessmentDegree.options),
    )
    .option("--data-dir <path>", DATA_DIR_HELP)
    .option("--json", JSON_HELP)
    .action(async (options) => {
      const dataRoot = dataRootFrom(options.dataDir, deps.env);
      const result = await withEngagement(dataRoot, options.engagement, deps, (opened) =>
        exportMatrix(opened, deps, {
          partial: options.partial === true,
          out: options.out,
          degree: options.degree,
        }),
      );
      writeResult(result, options, renderExportText);
    });
}

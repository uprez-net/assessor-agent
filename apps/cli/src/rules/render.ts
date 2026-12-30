import type {
  GapsReport,
  RfiReport,
  RuleOutputJson,
  RuleSettingsReport,
  RulesExportFormat,
} from "@aa/core";
import { FAILED_TEXT, RULE_SETTING_TEXT } from "@aa/rules";
import { proposalsText } from "#src/agent/render.ts";
import { shown } from "#src/output.ts";

/**
 * The text views of the rules commands. Questions, titles and details are client text: each is
 * shown on one line with every character that could break or reorder a terminal line replaced
 * (`excerptOf`), never logged.
 */

const EXPORTED: Readonly<Record<RulesExportFormat, string>> = {
  markdown: "Wrote the Markdown view to the --out file.\n",
  xlsx: "Wrote the XLSX workbook to the --out file.\n",
};

const exportedLine = (format: RulesExportFormat | undefined) =>
  format === undefined ? "" : EXPORTED[format];

const plural = (count: number, noun: string) => `${count} ${noun}${count === 1 ? "" : "s"}`;

/** One line per rule: what it gave, or why it was skipped. */
function outputLine(output: RuleOutputJson): string {
  const name = `${output.ruleId} ${output.title}`;
  if (output.failed === true) return `  ${name}: ${FAILED_TEXT}\n`;
  if (output.skippedFor !== undefined) {
    return `  ${name}: skipped, not run without ${RULE_SETTING_TEXT[output.skippedFor]}\n`;
  }
  return `  ${name}: ${plural(output.rows.length, "row")}, ${plural(output.findings.length, "finding")}\n`;
}

/**
 * `aa gaps`: each rule's counts, then the requests drafted from the gaps, ranked, then the
 * proposals for the gaps' controls when the model step ran.
 */
export function renderGapsText(report: GapsReport): string {
  const mode = report.rulesOnly ? " (rules only, no model)" : "";
  const lines = [`Rules run on engagement ${report.engagementId}${mode}:\n`];
  lines.push(...report.outputs.map(outputLine));
  lines.push(`\n${plural(report.requests.length, "request")} drafted from the gaps:\n`);
  for (const request of report.requests) {
    const controls = request.ismIds.length === 0 ? "no control linked" : request.ismIds.join(", ");
    lines.push(`${String(request.rank).padStart(4)}. ${shown(request.question)} (${controls})\n`);
  }
  if (report.proposals !== undefined) {
    lines.push(proposalsText(report.proposals, report.notAssessed));
  }
  lines.push(exportedLine(report.exported));
  return lines.join("");
}

/** `aa rfi`: the log, then the chase list. */
export function renderRfiText(report: RfiReport): string {
  const lines = [];
  if (report.raised > 0) lines.push(`Raised ${plural(report.raised, "request")}.\n`);
  lines.push(`RFI log of engagement ${report.engagementId} on ${report.asOf}:\n`);
  for (const row of report.log) {
    const controls = row.ismIds.length === 0 ? "" : ` (${row.ismIds.join(", ")})`;
    lines.push(
      `  ${row.number} ${row.status}, ${row.daysOpen} days: ${shown(row.question)}${controls}\n`,
    );
  }
  if (report.log.length === 0) lines.push("  No requests raised.\n");
  lines.push(`\nChase list (${report.chase.length}):\n`);
  for (const item of report.chase)
    lines.push(`  ${item.subject} ${item.kind}: ${shown(item.detail)}\n`);
  lines.push(exportedLine(report.exported));
  return lines.join("");
}

/** `aa rules set` and `aa rules show`: which settings are set, and which this command changed. */
export function renderSettingsText(report: RuleSettingsReport): string {
  const set = Object.keys(report.settings);
  const lines = [`Rule settings of engagement ${report.engagementId}:\n`];
  lines.push(set.length === 0 ? "  None set.\n" : `  Set: ${set.join(", ")}.\n`);
  if (report.changed.length > 0) lines.push(`  Changed: ${report.changed.join(", ")}.\n`);
  return lines.join("");
}

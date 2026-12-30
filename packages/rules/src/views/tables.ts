import { type EngineRecord, maskSecrets, type RuleFinding, type RuleSetting } from "@aa/core";
import { type Cell, type RuleOutput, type Table, tableOf } from "#src/rule.ts";

/** What the Markdown and XLSX views share: the engine line and the findings table. */

/**
 * A cell as both views print it: text with any secret in it masked, so no view (nor the export
 * made from it) repeats a password or key a redaction finding quotes (FR-49, #141).
 */
export const viewCell = (cell: Cell): Cell => (typeof cell === "string" ? maskSecrets(cell) : cell);

/** The engine as one line of text: `rules FR-40 v1`, or the model and its prompt version. */
export const engineText = (engine: EngineRecord): string =>
  engine.kind === "rules"
    ? `rules ${engine.ruleId} v${engine.version}`
    : `model ${engine.model} (${engine.promptVersion})`;

/** Every finding as a table, the columns shared by both views. */
export const findingsTable = (findings: readonly RuleFinding[]): Table =>
  tableOf(
    [
      { header: "Rule", cell: (f: RuleFinding) => f.ruleId },
      { header: "Kind", cell: (f) => f.kind },
      { header: "Subject", cell: (f) => f.subject },
      { header: "Files", cell: (f) => f.paths.join("; ") },
      { header: "Quotes", cell: (f) => f.quotes.map((q) => `"${q.quote}" (${q.path})`).join("; ") },
      { header: "Detail", cell: (f) => f.detail },
    ],
    findings,
  );

/** What each setting holds, for the line that says why a rule was skipped. */
export const RULE_SETTING_TEXT: Readonly<Record<RuleSetting, string>> = {
  documentSet: "the assessment date and the expected-documents list",
  coverage: "the pinned ISM release bundled in this build",
  columnMappings: "the confirmed column mappings",
  lintRules: "the firm's lint rule set",
  rfiLog: "the RFI log",
  interviews: "the interview questions",
  justifications: "the justification requests",
};

/** The line a failed rule's output carries in every view. */
export const FAILED_TEXT = "Failed: the rule stopped unexpectedly, so it gave no rows or findings.";

/** The line a skipped or failed output carries in both views; undefined for one that ran. */
export const skippedText = (output: RuleOutput): string | undefined => {
  if (output.failed === true) return FAILED_TEXT;
  return output.skippedFor === undefined
    ? undefined
    : `Skipped: not run without ${RULE_SETTING_TEXT[output.skippedFor]}.`;
};

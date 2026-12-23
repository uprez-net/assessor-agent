import {
  aaError,
  BUILT_IN_LINT_CHECKS,
  definedFields,
  err,
  LintRuleSet,
  type MatrixLintRow,
  ok,
} from "@aa/core";
import { tablesOfControlRows } from "#src/control-columns.ts";
import {
  builtInProblems,
  controlName,
  DEFAULT_SEVERITY,
  firmProblems,
  type Problem,
} from "#src/lint-checks.ts";
import { inPathOrder } from "#src/order.ts";
import { type Column, defineRule, type FindingDraft, type RuleOutput } from "#src/rule.ts";

/**
 * FR-48, PRD task 12: matrix lint. Every controls matrix in the evidence (a control sheet read
 * through `controlRows`, with an outcome column) is checked for rows with no justification,
 * Effective resting only on Poor evidence, outcomes outside the framework's terms, justifications
 * copied between rows and malformed control ids, then for the firm's own checks
 * (`RuleInput.lintRules`). Each problem is a row with its severity; an error blocks `aa seal`.
 */

const lintRow = (problem: Problem): MatrixLintRow => ({
  check: problem.check,
  severity: problem.severity,
  path: problem.row.path,
  control: problem.row.writtenAs,
  ...definedFields({ sheet: problem.row.sheet, ismId: problem.row.ismId }),
  detail: problem.detail,
});

const finding = (problem: Problem): FindingDraft<string> => ({
  kind: problem.check,
  subject: controlName(problem.row).slice(0, 200),
  paths: [problem.row.path],
  quotes: problem.quotes.map((quote) => ({ path: problem.row.path, quote: quote.slice(0, 500) })),
  detail: problem.detail,
});

const COLUMNS: readonly Column<MatrixLintRow>[] = [
  { header: "Severity", cell: (row) => row.severity },
  { header: "Check", cell: (row) => row.check },
  { header: "Control", cell: (row) => row.ismId ?? row.control },
  { header: "As written", cell: (row) => row.control },
  { header: "File", cell: (row) => row.path },
  { header: "Sheet", cell: (row) => row.sheet },
  { header: "Detail", cell: (row) => row.detail },
];

export const matrixLint = defineRule({
  id: "FR-48",
  version: 1,
  title: "Matrix lint",
  kinds: BUILT_IN_LINT_CHECKS as readonly string[],
  columns: COLUMNS,
  evaluate: (input) => {
    const { lintRules } = input;
    const ruleSet = LintRuleSet.safeParse(lintRules ?? {});
    if (!ruleSet.success) {
      return err(aaError("USER_INVALID_ARGUMENT", "The firm's lint rule set is not valid"));
    }
    const { severities = {}, checks = [] } = ruleSet.data;
    const rows = inPathOrder(input.documents)
      .flatMap((document) => tablesOfControlRows(document, input).flat())
      .filter((row) => row.mapped.has("status"));
    const problems = [
      ...BUILT_IN_LINT_CHECKS.flatMap((check) => {
        const severity = severities[check] ?? DEFAULT_SEVERITY[check];
        return severity === "off" ? [] : builtInProblems(check, severity, rows);
      }),
      ...checks.flatMap((check) => firmProblems(check, rows)),
    ];
    return ok({ rows: problems.map(lintRow), findings: problems.map(finding) });
  },
});

/** How many errors a lint output holds; `aa seal` refuses to seal while any remain. */
export const lintErrors = (output: RuleOutput<MatrixLintRow>): number =>
  output.rows.filter((row) => row.severity === "error").length;

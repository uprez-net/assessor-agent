/**
 * @aa/rules: deterministic checks FR-40 to FR-50. Every rule is a `defineRule` in `src/rules/`,
 * listed in `RULES`; `runTask` runs them before any model step and records which engine made
 * each output (FR-50); `toMarkdown` and `toXlsx` are the views. See README.md.
 */

export {
  type ControlRow,
  controlIdColumn,
  controlRows,
  proposeColumnMapping,
} from "#src/control-columns.ts";
export {
  ownLines,
  ownRawLines,
  type RuleDocument,
  type RuleInput,
  type RuleSettingsInput,
} from "#src/input.ts";
export { kindsOfFiles, loadRuleInput } from "#src/load.ts";
export {
  type DocumentMetadata,
  documentMetadata,
  FRONT_LINES,
  type FrontField,
  frontFieldValue,
  frontLine,
} from "#src/metadata.ts";
export { isTabular, type PagedLine, pagedLines, pagedRawLines } from "#src/own-text.ts";
export {
  type Cell,
  type Column,
  defineRule,
  type EarlierOutputs,
  type Evaluation,
  type FindingDraft,
  type InputWith,
  type Rule,
  type RuleOutput,
  type RuleSpec,
  type Table,
  tableOf,
} from "#src/rule.ts";
export type { CoverageInput } from "#src/rules/control-coverage.ts";
export type { DocumentSetInput } from "#src/rules/document-set.ts";
export {
  controlCoverage,
  controlMatrix,
  crossReferences,
  DEFAULT_HOUSE_STYLE,
  documentSet,
  documentsReviewed,
  evidenceRegister,
  gapRequests,
  interviewPacks,
  justificationWording,
  lintErrors,
  matrixLint,
  numberedRfis,
  RULES,
  redactionCheck,
  rfiLog,
} from "#src/rules/index.ts";
export {
  type ModelStep,
  runRules,
  runTask,
  type TaskOptions,
  type TaskRun,
} from "#src/run.ts";
export { findSensitive, type Sensitive } from "#src/sensitive.ts";
export {
  loadRfis,
  loadSettings,
  type RuleContext,
  saveSettings,
  settingsInput,
} from "#src/settings.ts";
export { columnOf, type TextTable, textTables } from "#src/text-tables.ts";
export { toMarkdown } from "#src/views/markdown.ts";
export {
  engineText,
  FAILED_TEXT,
  findingsTable,
  RULE_SETTING_TEXT,
  skippedText,
} from "#src/views/tables.ts";
export { toXlsx } from "#src/views/xlsx.ts";

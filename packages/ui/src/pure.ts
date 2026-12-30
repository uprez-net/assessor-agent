/**
 * @aa/ui/pure: the shell's and the review screen's pure state, with no Ink and no React, for the
 * desktop app's webview (decision 0010). One definition each: the terminal app and the desktop
 * app draw the same state with their own views.
 */

export {
  DETAILS_LABELS,
  type DetailsForm,
  RESPONSIBILITIES,
  startDetails,
} from "#src/review/details-form.ts";
export { evidenceLines } from "#src/review/evidence.ts";
export {
  filterItems,
  hasNewSuggestion,
  matchesFilter,
  NO_FILTER,
  needsAssessor,
  OUTCOME_FILTERS,
  type OutcomeFilter,
  type ReviewFilter,
  STATUS_FILTERS,
  type StatusFilter,
  shownOutcome,
} from "#src/review/filter.ts";
export { highlightedLines, type Segment, segmentsOf } from "#src/review/highlight.ts";
export { KEY_HELP, pressKey } from "#src/review/keys.ts";
export { ACTION_DONE, statusLabel } from "#src/review/labels.ts";
export {
  BROWSE,
  decided,
  detailed,
  type Intent,
  initialState,
  type KeyPress,
  type Mode,
  moveTo,
  type ReviewState,
  refilter,
  refused,
  resized,
  type Step,
  selectedItem,
} from "#src/review/state.ts";
export type { ReviewEvidence, ReviewItem } from "#src/review/types.ts";
export { clamp, type ListWindow, listWindow } from "#src/review/window.ts";
export { ACTION_DESCRIPTIONS, actionDescription } from "#src/shell/action-help.ts";
export { actionText } from "#src/shell/commands.ts";
export { KEYMAP, type KeyHelp, type KeySection } from "#src/shell/copy.ts";
export { formState, formValues, MAX_FIELD_CHARS } from "#src/shell/form.ts";
export { choiceText, type FuzzyMatch, fuzzyFilter, fuzzyMatch } from "#src/shell/fuzzy.ts";
export { GLOSSARY, type GlossaryEntry, glossaryEntry } from "#src/shell/glossary.ts";
export { serverGuide, setupNextStep } from "#src/shell/setup-help.ts";
export {
  BASE_URL_HELP,
  CLASSIFICATION_CHOICES,
  CLASSIFICATION_HELP,
  ENDPOINT_HELP,
  HOSTED_SETUP_NOTE,
  hostedProviderNote,
  ISM_HELP,
  KEY_ENV_HELP,
  LOCAL_SERVER_HELP,
  MODEL_HELP,
  MODEL_LIST_HELP,
  NAME_HELP,
  PROVIDER_CARDS,
  PROVIDER_HELP,
  RECOVERY_HELP,
  releaseChoices,
} from "#src/shell/wizard-help.ts";

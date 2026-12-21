import {
  AssessmentMethod,
  type AssessmentOutcome,
  type ControlDetails,
  MAX_MEMORY_TEXT_CHARS,
  PlainDate,
  Responsibility,
  terminalText,
} from "@aa/core";
import { shownOutcome } from "#src/review/filter.ts";
import type { DetailsRequest, ReviewItem } from "#src/review/types.ts";

/**
 * The details form of the review screen (#172, #173): one step per field, each typed or chosen
 * by key, the current details as the starting point. The steps for the report's control overview
 * appear only for the outcomes ASD's tables list: the business-decision reason for Not
 * implemented, a remediation for Ineffective, Not implemented and No visibility, and its expected
 * date for the first two. Pure: the screen feeds keys in and draws `detailsPrompt`.
 */

export type DetailsStep =
  | "implementation"
  | "responsibility"
  | "provider"
  | "methods"
  | "businessDecision"
  | "remediation"
  | "remediationDue";

/** The details being edited: the request without its control. */
export type DetailsDraft = Omit<DetailsRequest, "ismId">;

export interface DetailsForm {
  readonly kind: "details";
  readonly step: DetailsStep;
  readonly draft: DetailsDraft;
  /** The text of a typed step, or the chosen index of the responsibility step. */
  readonly text: string;
  readonly choice: number;
  readonly outcome: AssessmentOutcome | undefined;
}

/** A key, as the form reads it. */
export interface FormKey {
  readonly input: string;
  readonly up?: boolean;
  readonly down?: boolean;
  readonly enter?: boolean;
  readonly backspace?: boolean;
}

/** What a key did: the form goes on, is done with a request, or refused the text with a note. */
export type FormStep =
  | { readonly kind: "form"; readonly form: DetailsForm; readonly message?: string }
  | { readonly kind: "done"; readonly draft: DetailsDraft };

/** The responsibility choices, by the number the form takes: 0 for not set. */
export const RESPONSIBILITIES = [undefined, ...Responsibility.options] as const;
const METHODS = AssessmentMethod.options;
const TEXT_LIMIT: Partial<Record<DetailsStep, number>> = { provider: 200, remediationDue: 10 };
/** Each step's label, the same in the terminal and desktop apps. */
export const DETAILS_LABELS: Readonly<Record<DetailsStep, string>> = {
  implementation: "Implementation",
  responsibility: "Responsibility",
  provider: "Provider's name",
  methods: "Assessment methods",
  businessDecision: "Business decision: operational rationale and mitigating factors",
  remediation: "Recommended remediation",
  remediationDue: "Expected remediation date (YYYY-MM-DD)",
};
const BAD_DATE = "Give the date as YYYY-MM-DD, or leave it empty";

const REMEDIATION: readonly AssessmentOutcome[] = [
  "Ineffective",
  "Not implemented",
  "No visibility",
];
const DATED: readonly AssessmentOutcome[] = ["Ineffective", "Not implemented"];

/** Whether a step is asked for, given the draft so far and the control's outcome. */
function asked(step: DetailsStep, draft: DetailsDraft, outcome: AssessmentOutcome | undefined) {
  switch (step) {
    case "provider":
      return draft.responsibility === "Provider" || draft.responsibility === "Shared";
    case "businessDecision":
      return outcome === "Not implemented";
    case "remediation":
      return outcome !== undefined && REMEDIATION.includes(outcome);
    case "remediationDue":
      return outcome !== undefined && DATED.includes(outcome);
    default:
      return true;
  }
}

const ORDER: readonly DetailsStep[] = [
  "implementation",
  "responsibility",
  "provider",
  "methods",
  "businessDecision",
  "remediation",
  "remediationDue",
];

/** The form at `step`, its text or choice taken from the draft. */
function at(step: DetailsStep, draft: DetailsDraft, outcome: AssessmentOutcome | undefined) {
  const value = step === "methods" || step === "responsibility" ? undefined : draft[step];
  const choice = Math.max(0, RESPONSIBILITIES.indexOf(draft.responsibility));
  return { kind: "details", step, draft, text: value ?? "", choice, outcome } as const;
}

/** The next step asked for after `form`'s, or done. */
function next(form: DetailsForm, draft: DetailsDraft): FormStep {
  const later = ORDER.slice(ORDER.indexOf(form.step) + 1);
  const step = later.find((candidate) => asked(candidate, draft, form.outcome));
  return step === undefined
    ? { kind: "done", draft: dropUnasked(draft, form.outcome) }
    : { kind: "form", form: at(step, draft, form.outcome) };
}

/** The draft without fields whose step is not asked for (a provider once the organisation owns it). */
function dropUnasked(draft: DetailsDraft, outcome: AssessmentOutcome | undefined): DetailsDraft {
  const kept: Record<string, unknown> = { methods: draft.methods };
  for (const step of ORDER) {
    if (step !== "methods" && asked(step, draft, outcome) && draft[step] !== undefined) {
      kept[step] = draft[step];
    }
  }
  return kept as DetailsDraft;
}

/** Starts the form on the selected control, from its current details. */
export function startDetails(item: ReviewItem): DetailsForm {
  const { details } = item;
  const draft: DetailsDraft =
    details === undefined ? { methods: [] } : withoutRecordFields(details);
  return at("implementation", draft, shownOutcome(item));
}

function withoutRecordFields(details: ControlDetails): DetailsDraft {
  const { id: _id, ismId: _ismId, assessor: _assessor, at: _at, ...draft } = details;
  return draft;
}

/** Typed or pasted text, each terminal control or line break made a space. */
const printable = (input: string) => terminalText(input).replaceAll("\n", " ");

function typed(form: DetailsForm, key: FormKey): FormStep {
  if (key.backspace) return { kind: "form", form: { ...form, text: form.text.slice(0, -1) } };
  if (!key.enter) {
    const limit = TEXT_LIMIT[form.step] ?? MAX_MEMORY_TEXT_CHARS;
    const text = (form.text + printable(key.input)).slice(0, limit);
    return { kind: "form", form: { ...form, text } };
  }
  const value = form.text.trim();
  if (form.step === "remediationDue" && value !== "" && !PlainDate.safeParse(value).success) {
    return { kind: "form", form, message: BAD_DATE };
  }
  const { [form.step as "implementation"]: _old, ...rest } = form.draft;
  return next(form, value === "" ? (rest as DetailsDraft) : { ...form.draft, [form.step]: value });
}

function chosen(form: DetailsForm, key: FormKey): FormStep {
  const digit = Number.parseInt(key.input, 10);
  const count = RESPONSIBILITIES.length;
  if (digit >= 0 && digit < count) return { kind: "form", form: { ...form, choice: digit } };
  const move = key.up || key.input === "k" ? -1 : key.down || key.input === "j" ? 1 : 0;
  if (move !== 0) {
    return { kind: "form", form: { ...form, choice: (form.choice + move + count) % count } };
  }
  if (!key.enter) return { kind: "form", form };
  const { responsibility: _old, ...rest } = form.draft;
  const responsibility = RESPONSIBILITIES[form.choice];
  return next(form, responsibility === undefined ? rest : { ...rest, responsibility });
}

function toggled(form: DetailsForm, key: FormKey): FormStep {
  if (key.enter) return next(form, form.draft);
  const method = METHODS[Number.parseInt(key.input, 10) - 1];
  if (method === undefined) return { kind: "form", form };
  const { methods } = form.draft;
  const flipped = methods.includes(method)
    ? methods.filter((m) => m !== method)
    : METHODS.filter((m) => m === method || methods.includes(m));
  return { kind: "form", form: { ...form, draft: { ...form.draft, methods: flipped } } };
}

/** One key on the form. */
export function pressFormKey(form: DetailsForm, key: FormKey): FormStep {
  if (form.step === "responsibility") return chosen(form, key);
  if (form.step === "methods") return toggled(form, key);
  return typed(form, key);
}

/** The key line for the form's step. */
export function detailsPrompt(form: DetailsForm): string {
  const label = DETAILS_LABELS[form.step];
  if (form.step === "responsibility") {
    const choices = RESPONSIBILITIES.map((r, i) => `${i} ${r ?? "not set"}`).join("  ");
    return `${label}: [${form.choice}] (Up/Down or 0-${RESPONSIBILITIES.length - 1}, Enter, Esc)  ${choices}`;
  }
  if (form.step === "methods") {
    const boxes = METHODS.map(
      (m, i) => `[${form.draft.methods.includes(m) ? "x" : " "}] ${i + 1} ${m}`,
    ).join("  ");
    return `${label}: ${boxes} (1-${METHODS.length} toggle, Enter next, Esc)`;
  }
  return `${label} (Enter next, empty clears, Esc cancels): ${form.text}_`;
}

/** The request the finished form makes for the selected control. */
export const detailsRequest = (item: ReviewItem, draft: DetailsDraft): DetailsRequest => ({
  ismId: item.control.ismId,
  ...draft,
});

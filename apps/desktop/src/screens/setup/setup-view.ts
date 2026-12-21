import {
  type GuiPrompt,
  type GuiTone,
  ModelProvider,
  SETUP_DONE_TITLE,
  SETUP_MOVES,
  SETUP_QUESTION_TITLES,
  type SetupStep,
  SetupStep as SetupSteps,
} from "@aa/core";
import type { BadgeTone } from "#src/kit/Badge.tsx";
import type { IconName } from "#src/kit/icons.tsx";

/**
 * How the desktop app draws the guided setup in its own pane (#260): the sidecar runs the same
 * flow as `aa setup` and asks its questions; these pure functions only decide how each question
 * and finding looks. No setup logic lives here.
 */

const MOVES = new Set<string>(Object.values(SETUP_MOVES));
const choicesOf = (prompt: GuiPrompt) => prompt.choices ?? [];

/**
 * The move after a step (Continue, Check again, Back, Leave): drawn as footer buttons. A select
 * that offers its own entry ("Type another name…") is a model question, whatever its choices.
 */
export const isMovePrompt = (prompt: GuiPrompt): boolean =>
  prompt.kind === "select" &&
  prompt.custom === undefined &&
  choicesOf(prompt).length > 0 &&
  choicesOf(prompt).every((choice) => MOVES.has(choice.value));

/** The model server question: drawn as provider cards in two groups. */
export const isProviderPrompt = (prompt: GuiPrompt): boolean =>
  prompt.kind === "select" &&
  prompt.custom === undefined &&
  choicesOf(prompt).length > 0 &&
  choicesOf(prompt).every((choice) => ModelProvider.safeParse(choice.value).success);

/**
 * The step an open question belongs to, for the questions asked before their step has written
 * anything (the provider, the server address, the two models); null for any other question.
 */
export const questionStepOf = (prompt: GuiPrompt): SetupStep | null => {
  const { provider, serverAddress, chatModel, embeddingsModel } = SETUP_QUESTION_TITLES;
  if (prompt.title === provider || prompt.title === serverAddress) return "server";
  if (prompt.title.startsWith(chatModel) || prompt.title.startsWith(embeddingsModel))
    return "models";
  if (prompt.title === SETUP_DONE_TITLE) return "summary";
  return null;
};

/** The question on the summary page, which ends setup. */
export const isSummaryPrompt = (prompt: GuiPrompt): boolean => prompt.title === SETUP_DONE_TITLE;

export interface MoveButton {
  readonly value: string;
  readonly label: string;
  readonly icon: IconName;
  readonly primary: boolean;
}

const MOVE_ICONS: Readonly<Record<string, IconName>> = {
  [SETUP_MOVES.continue]: "chevron-right",
  [SETUP_MOVES.again]: "refresh",
  [SETUP_MOVES.back]: "chevron-left",
  [SETUP_MOVES.leave]: "close",
  [SETUP_MOVES.create]: "add",
};

/** The footer's buttons, in the flow's own words, the first move primary and Back after it. */
export const moveButtons = (prompt: GuiPrompt): MoveButton[] =>
  choicesOf(prompt).map((choice, index) => ({
    value: choice.value,
    label: choice.label,
    icon: MOVE_ICONS[choice.value] ?? "chevron-right",
    primary: index === 0,
  }));

/** A check's result, from the tone the flow gives its findings. */
export type CheckResult = "passed" | "attention" | "failed" | "skipped";

export const resultOf = (tone: GuiTone): CheckResult | null => {
  if (tone === "success") return "passed";
  if (tone === "warning") return "attention";
  if (tone === "error") return "failed";
  if (tone === "info") return "skipped";
  return null;
};

/** Each result in words, an icon and a colour, never colour alone. */
export const RESULT_LOOK: Readonly<
  Record<CheckResult, { readonly words: string; readonly icon: IconName; readonly tone: BadgeTone }>
> = {
  passed: { words: "Passed", icon: "success", tone: "ok" },
  attention: { words: "Needs attention", icon: "warning", tone: "warning" },
  failed: { words: "Failed", icon: "error", tone: "danger" },
  skipped: { words: "Not contacted", icon: "hosted", tone: "info" },
};

/** Where each step stands on the rail. */
export type StepState = "done" | "current" | "todo";

export const stepState = (step: SetupStep, current: SetupStep, ended: boolean): StepState => {
  if (ended) return "done";
  const at = SetupSteps.options.indexOf(step);
  const now = SetupSteps.options.indexOf(current);
  return at < now ? "done" : at === now ? "current" : "todo";
};

export const STEP_LOOK: Readonly<
  Record<StepState, { readonly icon: IconName; readonly words: string }>
> = {
  done: { icon: "success", words: "done" },
  current: { icon: "chevron-right", words: "current step" },
  todo: { icon: "more", words: "to do" },
};

/**
 * What the new engagement wizard starts from after setup: the provider chosen there, if any, and
 * the address typed for it.
 */
export interface SetupChoice {
  readonly provider?: ModelProvider | undefined;
  readonly endpoint?: string | undefined;
}

/** Whether a setup question asks for the server's address, the only answer kept as `endpoint`. */
export const isServerAddressPrompt = (prompt: GuiPrompt): boolean =>
  prompt.kind === "text" && prompt.title === SETUP_QUESTION_TITLES.serverAddress;

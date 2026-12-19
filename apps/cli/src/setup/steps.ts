import { SetupStep } from "@aa/core";

/**
 * The guided steps of `aa setup` (P13-T2) as pure state: which step is shown, and whether the
 * assessor finished or left. Moving never skips a step, `back` stops at the first, and once
 * finished or left nothing changes it.
 */
export const SETUP_STEPS = SetupStep.options;

/** Each step's title on screen. */
export const STEP_TITLES: Readonly<Record<SetupStep, string>> = {
  welcome: "Welcome",
  server: "Model server",
  models: "Models per role",
  keychain: "OS keychain",
  check: "Check the installation",
  summary: "Summary",
};

export type SetupEvent =
  { readonly kind: "next" } | { readonly kind: "back" } | { readonly kind: "leave" };

export interface SetupProgress {
  readonly index: number;
  readonly finished: boolean;
  readonly left: boolean;
}

export const startSetup = (): SetupProgress => ({ index: 0, finished: false, left: false });

/** The progress after one event. */
export function stepSetup(progress: SetupProgress, event: SetupEvent): SetupProgress {
  if (progress.finished || progress.left) return progress;
  switch (event.kind) {
    case "next":
      return progress.index >= SETUP_STEPS.length - 1
        ? { ...progress, finished: true }
        : { ...progress, index: progress.index + 1 };
    case "back":
      return { ...progress, index: Math.max(0, progress.index - 1) };
    case "leave":
      return { ...progress, left: true };
  }
}

/** The step shown. */
export const stepOf = (progress: SetupProgress): SetupStep =>
  SETUP_STEPS[progress.index] ?? "welcome";

/** The header's words for the step shown, such as `2 of 6 · Model server`. */
export const stepLabel = (progress: SetupProgress): string =>
  `${progress.index + 1} of ${SETUP_STEPS.length} · ${STEP_TITLES[stepOf(progress)]}`;

/** True while the guided screen should keep asking. */
export const setupRunning = (progress: SetupProgress): boolean =>
  !progress.finished && !progress.left;

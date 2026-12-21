import { SETUP_STEP_TITLES, type SetupStep, SetupStep as SetupStepSchema } from "@aa/core";
import type { LogEntry } from "#src/state/app-state.ts";

/**
 * Which setup step the guided flow is on (P14-T5): the flow writes each step's findings under
 * the step's own title, so the newest such block since setup began names the step.
 */
export function setupStepOf(log: readonly LogEntry[], since: number): SetupStep | null {
  const byTitle = new Map(
    SetupStepSchema.options.map((step) => [SETUP_STEP_TITLES[step], step] as const),
  );
  for (let at = log.length - 1; at >= 0; at -= 1) {
    const entry = log[at] as LogEntry;
    if (entry.id <= since) break;
    const step = entry.title === undefined ? undefined : byTitle.get(entry.title);
    if (step !== undefined) return step;
  }
  return null;
}

/** The setup blocks written since setup began, oldest first. */
export const setupBlocks = (log: readonly LogEntry[], since: number): LogEntry[] =>
  log.filter((entry) => entry.id > since && entry.title !== undefined);

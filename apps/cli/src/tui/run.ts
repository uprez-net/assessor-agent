import { createShellStore } from "@aa/ui";
import type { CommandDeps } from "#src/program.ts";
import { TUI_ACTIONS } from "#src/tui/actions/index.ts";
import { createTuiApp } from "#src/tui/app.ts";
import type { GuidedSetup } from "#src/tui/setup-flow.ts";

export interface TuiRun {
  readonly dataRoot: string;
  readonly engagement: string | undefined;
  readonly idleMinutes: number;
  readonly color: boolean;
  /** `aa setup`: run the guided setup first. */
  readonly setup?: Omit<GuidedSetup, "offerCreate"> | undefined;
}

/**
 * Opens the app and resolves once it has closed, with the engagement locked. Loaded only by
 * `aa tui`, so Ink and React never load for any other command.
 */
export async function runTui(deps: CommandDeps, run: TuiRun): Promise<void> {
  const store = createShellStore();
  const app = createTuiApp(store, deps, { ...run, actions: TUI_ACTIONS });
  app.start();
  await deps.appTerminal.show({ store, controller: app.controller, color: run.color });
}

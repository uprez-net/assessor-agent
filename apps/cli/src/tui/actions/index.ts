import type { TuiAction } from "#src/tui/action.ts";
import { ANALYSIS_ACTIONS } from "#src/tui/actions/analysis.ts";
import { CONNECTOR_ACTIONS } from "#src/tui/actions/connectors.ts";
import { CONTROLS_ACTIONS } from "#src/tui/actions/controls.ts";
import { EVIDENCE_ACTIONS } from "#src/tui/actions/evidence.ts";
import { MEMORY_ACTIONS } from "#src/tui/actions/memory.ts";
import { MODEL_ACTIONS } from "#src/tui/actions/models.ts";
import { OUTPUT_ACTIONS } from "#src/tui/actions/outputs.ts";
import { RFI_ACTIONS } from "#src/tui/actions/rfi.ts";
import { SETUP_ACTION } from "#src/tui/actions/setup.ts";
import { SYSTEM_ACTIONS } from "#src/tui/actions/system.ts";
import { UPDATE_ACTION } from "#src/tui/actions/update.ts";

/** Every action of the app, in the palette's order: every `aa` command a session needs, and more. */
export const TUI_ACTIONS: readonly TuiAction[] = [
  ...ANALYSIS_ACTIONS,
  ...EVIDENCE_ACTIONS,
  ...CONNECTOR_ACTIONS,
  ...MODEL_ACTIONS,
  ...RFI_ACTIONS,
  ...MEMORY_ACTIONS,
  ...CONTROLS_ACTIONS,
  ...OUTPUT_ACTIONS,
  ...SYSTEM_ACTIONS,
  UPDATE_ACTION,
  SETUP_ACTION,
];

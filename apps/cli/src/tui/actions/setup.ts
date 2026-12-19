import type { TuiAction } from "#src/tui/action.ts";
import { guidedSetup } from "#src/tui/setup-flow.ts";

/** `/setup`: the guided first-run setup again, from inside the app (P13-T2). */
export const SETUP_ACTION: TuiAction = {
  id: "setup",
  title: "Run the guided setup: model server, models, keychain, installation check",
  group: "App",
  slash: "setup",
  keywords: "aa setup first run install doctor model server keychain",
  engagement: false,
  cancellable: true,
  fields: [],
  async run(context) {
    await guidedSetup(context, { answers: {}, allowHosted: false, offerCreate: false });
    context.app.refreshHeader();
  },
};

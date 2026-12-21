import { readAnswers } from "#src/setup/run.ts";
import { showError, type TuiAction } from "#src/tui/action.ts";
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
  fields: [
    {
      kind: "text",
      name: "from",
      label: "Answers file",
      hint: "optional: a JSON file of answers, as aa setup --from takes",
    },
  ],
  async run(context, values) {
    const from =
      typeof values.from === "string" && values.from.trim() !== "" ? values.from.trim() : undefined;
    const answers = await readAnswers({ from });
    if (!answers.ok) return showError(context, "Setup", answers.error);
    // The desktop app (the one that takes results as data) lists the hosted providers too, for
    // NC engagements (#260): setup never contacts one, and `aa init` keeps the hosted gate. The
    // terminal app's /setup offers them only with --allow-hosted, as before.
    const allowHosted = context.results !== undefined;
    await guidedSetup(context, { answers: answers.value, allowHosted, offerCreate: false });
    context.app.refreshHeader();
  },
};

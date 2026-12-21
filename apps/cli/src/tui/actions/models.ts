import { ok, TIER_DEFAULTS } from "@aa/core";
import { configReport } from "#src/model/config.ts";
import {
  renderModelConfigText,
  renderModelTestText,
  renderTierDefaultsText,
} from "#src/model/render.ts";
import { runModelTest } from "#src/model/test-call.ts";
import { report, type TuiAction } from "#src/tui/action.ts";
import { opened } from "#src/tui/actions/opened.ts";
import { pickModel } from "#src/tui/model-picker.ts";

const GROUP = "Models";

/** The model dropdown (Ctrl-O, `/model`): role, provider, then a model the endpoint lists. */
export const chooseModel: TuiAction = {
  id: "models",
  title: "Choose the chat or embeddings model",
  group: GROUP,
  slash: "model",
  shortcut: "Ctrl-O",
  keywords: "aa model set provider switch swap dropdown ollama openai anthropic gemini",
  fields: [],
  run: (context) => pickModel(context, opened(context)),
};

const listModels: TuiAction = {
  id: "model-list",
  title: "Show the models in force",
  group: GROUP,
  slash: "models",
  keywords: "aa model list config provider",
  fields: [],
  async run(context) {
    report(context, "Models", ok(configReport(opened(context))), renderModelConfigText);
  },
};

const testModel: TuiAction = {
  id: "model-test",
  title: "Try the chat model with one tiny synthetic prompt",
  group: GROUP,
  slash: "model-test",
  keywords: "aa model test latency ping",
  fields: [],
  async run(context) {
    const engagement = opened(context);
    context.work.stage("Sending one synthetic prompt (no evidence) to the chat model");
    const result = await runModelTest(engagement, "chat", context.deps);
    report(context, "Model test", result, renderModelTestText);
  },
};

const tierDefaults: TuiAction = {
  id: "model-defaults",
  title: "Show the recommended model per hardware tier",
  group: GROUP,
  slash: "model-defaults",
  keywords: "aa model defaults tier hardware recommend",
  engagement: false,
  fields: [],
  async run(context) {
    report(context, "Model defaults", ok(TIER_DEFAULTS), renderTierDefaultsText);
  },
};

export const MODEL_ACTIONS: readonly TuiAction[] = [
  chooseModel,
  listModels,
  testModel,
  tierDefaults,
];

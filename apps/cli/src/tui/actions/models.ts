import { ModelRole, ok, TIER_DEFAULTS } from "@aa/core";
import { configReport } from "#src/model/config.ts";
import { forgetModelKey } from "#src/model/forget-key.ts";
import {
  renderForgetKeyText,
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
  keywords:
    "aa model set provider switch swap dropdown ollama openai anthropic gemini openrouter vercel gateway",
  fields: [],
  run: (context) => pickModel(context, opened(context)),
};

const listModels: TuiAction = {
  id: "model-list",
  lane: "beside",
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
  lane: "beside",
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
  lane: "beside",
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

/** `aa model forget-key`: the keychain's API key for a role's provider removed, audited first. */
const forgetKey: TuiAction = {
  id: "model-forget-key",
  title: "Forget the API key the OS keychain holds for a role",
  group: GROUP,
  slash: "model-forget-key",
  keywords: "aa model forget-key remove delete api key keychain",
  fields: [
    {
      kind: "select",
      name: "role",
      label: "Whose key",
      hint: "the provider of that role's model",
      choices: ModelRole.options.map((role) => ({ value: role, label: `The ${role} model's` })),
    },
  ],
  async run(context, values) {
    const role = ModelRole.safeParse(values.role);
    const confirmed = await context.store.ask({
      kind: "confirm",
      title: "Remove the API key from the OS keychain?",
      message:
        "The removal is recorded in the audit log first. The role keeps its provider; set a key again with Choose model before its next call. Every engagement that uses this provider and server shares the key.",
      danger: true,
      initial: false,
    });
    if (!confirmed.ok || confirmed.value !== true || !role.success) return;
    const result = await forgetModelKey(opened(context), role.data, context.deps);
    report(context, "Forget API key", result, renderForgetKeyText);
    context.app.refreshHeader();
  },
};

export const MODEL_ACTIONS: readonly TuiAction[] = [
  chooseModel,
  listModels,
  testModel,
  tierDefaults,
  forgetKey,
];

import { type ModelEndpoint, ModelProvider, ModelRole, type Result } from "@aa/core";
import { checkHostedEndpoint, isHostedEndpoint, providerProfile } from "@aa/llm";
import type { Choice } from "@aa/ui";
import type { OpenEngagement } from "#src/engagement/session.ts";
import { activeConfig } from "#src/model/config.ts";
import { askHostedConsent, providerHint } from "#src/model/explain.ts";
import { renderModelConfigText } from "#src/model/render.ts";
import { setModel } from "#src/model/set.ts";
import { type ActionContext, report, showError } from "#src/tui/action.ts";

export const roleChoices = (opened: OpenEngagement): Choice[] => {
  const { config } = activeConfig(opened.log);
  return ModelRole.options.map((role) => ({
    value: role,
    label: role === "chat" ? "Chat model" : "Embeddings model",
    hint: `now ${config[role].model} (${config[role].provider})`,
  }));
};

export const providerChoices = (current: ModelProvider): Choice[] =>
  ModelProvider.options.map((provider) => ({
    value: provider,
    label: provider,
    hint: provider === current ? `${providerHint(provider)} · in use` : providerHint(provider),
  }));

/** The base URL: a hosted provider's own, else the one in use or the local default, editable. */
async function baseUrlFor(
  context: ActionContext,
  provider: ModelProvider,
  current: ModelEndpoint,
): Promise<string | null> {
  const base = providerProfile(provider).base;
  if (base.kind === "pinned") return base.url;
  const initial =
    current.provider === provider
      ? current.baseUrl
      : base.kind === "default"
        ? base.url
        : undefined;
  const typed = await context.deps.prompter.text({
    message: base.kind === "user" ? "Base URL of the server" : "Base URL of the local server",
    ...(initial !== undefined && { defaultValue: initial }),
  });
  return typed.ok ? typed.value.trim() : null;
}

/** A hosted endpoint: the classification gate first (OS, P, S, TS refused), then the assessor's yes. */
async function hostedAllowed(
  context: ActionContext,
  opened: OpenEngagement,
  baseUrl: string,
): Promise<Result<boolean>> {
  const gate = checkHostedEndpoint(
    { classification: opened.manifest.classification, allowHosted: true },
    baseUrl,
  );
  if (!gate.ok) return gate;
  return askHostedConsent(context.deps.prompter, baseUrl);
}

/**
 * The model picker (Ctrl-O): role, then provider and its base URL, then `aa model set`'s own
 * questions: where the key is kept, then the model from what the provider lists for the role, to
 * filter with each one's kind, context and size (#265, #267). The hosted gate, the endpoint
 * allow-list and the audit entry are exactly the CLI's.
 */
export async function pickModel(context: ActionContext, opened: OpenEngagement): Promise<void> {
  const picked = await context.store.ask({
    kind: "select",
    title: "Which model",
    choices: roleChoices(opened),
    initial: "chat",
  });
  const role = picked.ok ? ModelRole.safeParse(picked.value) : null;
  if (role === null || !role.success) return;
  const current = activeConfig(opened.log).config[role.data];
  const provider = await context.store.ask({
    kind: "select",
    title: "Provider",
    choices: providerChoices(current.provider),
    initial: current.provider,
  });
  const chosen = provider.ok ? ModelProvider.safeParse(provider.value) : null;
  if (chosen === null || !chosen.success) return;
  const baseUrl = await baseUrlFor(context, chosen.data, current);
  if (baseUrl === null) return;
  const hosted = isHostedEndpoint(baseUrl);
  if (hosted) {
    const yes = await hostedAllowed(context, opened, baseUrl);
    if (!yes.ok) return showError(context, "Model", yes.error);
    if (!yes.value) return;
  }
  const request = {
    role: role.data,
    provider: chosen.data,
    options: { baseUrl },
    allowHosted: hosted,
  };
  const result = await setModel(opened, context.deps, request);
  if (report(context, "Model", result, renderModelConfigText)) context.app.refreshHeader();
}

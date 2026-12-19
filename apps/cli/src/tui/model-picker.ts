import {
  type ApiKey,
  ApiKeyEnvVar,
  type ApiKeySource,
  type ModelEndpoint,
  ModelProvider,
  ModelRole,
  type Result,
} from "@aa/core";
import {
  checkHostedEndpoint,
  isHostedEndpoint,
  listModels,
  providerProfile,
  resolveApiKey,
} from "@aa/llm";
import type { Choice, ShellStore } from "@aa/ui";
import type { OpenEngagement } from "#src/engagement/session.ts";
import { activeConfig, engagementPolicy } from "#src/model/config.ts";
import { askHostedConsent, providerHint } from "#src/model/explain.ts";
import { renderModelConfigText } from "#src/model/render.ts";
import { setModel } from "#src/model/set.ts";
import { type ActionContext, errorText, report, showError } from "#src/tui/action.ts";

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

/**
 * The key for listing the models, if one is already there: the provider's usual variable, or a
 * key stored in the OS keychain for this endpoint. Never asked for here; the listing goes on
 * without one, and `setModel` asks where the key is kept.
 */
async function listingKey(
  context: ActionContext,
  endpoint: Pick<ModelEndpoint, "provider" | "baseUrl" | "model">,
): Promise<ApiKey | null> {
  const variable = providerProfile(endpoint.provider).keyVariable;
  const usual = variable === null ? null : ApiKeyEnvVar.safeParse(variable);
  const sources: ApiKeySource[] = [
    ...(usual?.success === true ? [{ from: "env" as const, variable: usual.data }] : []),
    { from: "keychain" },
  ];
  for (const apiKey of sources) {
    const key = await resolveApiKey({ ...endpoint, apiKey }, context.deps);
    if (key.ok && key.value !== null) return key.value;
  }
  return null;
}

/**
 * The models the endpoint offers, as a dropdown with a choice to type a name; when it cannot be
 * listed, why, and the name typed in.
 */
async function modelFor(
  context: ActionContext,
  opened: OpenEngagement,
  endpoint: Pick<ModelEndpoint, "provider" | "baseUrl">,
  current: ModelEndpoint,
  hosted: boolean,
): Promise<string | null> {
  const { config } = activeConfig(opened.log);
  const policy = { ...engagementPolicy(opened), allowHosted: hosted || config.allowHosted };
  context.work.stage(`Asking ${new URL(endpoint.baseUrl).host} which models it offers`);
  const apiKey = await listingKey(context, { ...endpoint, model: current.model });
  const listed = await listModels(endpoint, { policy, env: context.deps.env, apiKey });
  const inUse = current.provider === endpoint.provider ? current.model : undefined;
  const prompter = context.deps.prompter;
  context.work.stage("Choosing the model");
  if (!listed.ok || listed.value.length === 0) {
    const why = listed.ok ? "it offered none" : errorText(listed.error);
    context.store.append({
      kind: "notice",
      text: `The models could not be listed: ${why}. Type the name instead.`,
      tone: "warning",
    });
    const typed = await prompter.text({
      message: "Model name",
      ...(inUse !== undefined && { defaultValue: inUse }),
    });
    return typed.ok ? typed.value.trim() : null;
  }
  return chooseOffered(context.store, "Model", listed.value, inUse);
}

/**
 * The models a server offers as a dropdown to filter, with a choice to type another name; the
 * model picker's and `aa setup`'s one list. Null when the assessor backs out (Esc).
 */
export async function chooseOffered(
  store: ShellStore,
  title: string,
  offered: readonly string[],
  inUse: string | undefined,
): Promise<string | null> {
  const answer = await store.ask({
    kind: "select",
    title: `${title} (${offered.length} offered)`,
    message: "Type to filter.",
    choices: offered.map((name) => ({
      value: name,
      label: name,
      hint: name === inUse ? "in use" : undefined,
    })),
    initial: inUse,
    custom: "Type another name…",
  });
  return answer.ok && typeof answer.value === "string" ? answer.value : null;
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
 * The model picker (Ctrl-O): role, then provider, then the model from what the endpoint lists,
 * then where its key is kept. It ends in `aa model set`'s own code, so the hosted gate, the
 * endpoint allow-list and the audit entry are exactly the CLI's.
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
    if (!yes.ok) return showError(context.store, "Model", yes.error);
    if (!yes.value) return;
  }
  const endpoint = { provider: chosen.data, baseUrl };
  const model = await modelFor(context, opened, endpoint, current, hosted);
  if (model === null) return;
  context.work.stage("Checking and recording the choice");
  const request = {
    role: role.data,
    provider: chosen.data,
    options: { baseUrl, model },
    allowHosted: hosted,
  };
  const result = await setModel(opened, context.deps, request);
  if (report(context.store, "Model", result, renderModelConfigText)) context.app.refreshHeader();
}

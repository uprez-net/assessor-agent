import {
  type ModelConfigReport,
  type ModelProvider,
  type ModelRole,
  map,
  type Result,
} from "@aa/core";
import type { OpenEngagement } from "#src/engagement/session.ts";
import { askModelChoice, type ModelChoiceOptions } from "#src/model/choice.ts";
import { activeConfig, configReport, engagementPolicy } from "#src/model/config.ts";
import { prepareConfig, recordConfig, warnHosted } from "#src/model/record.ts";
import type { CommandDeps } from "#src/program.ts";

/** One `aa model set`: which role, which provider, the options given and `--allow-hosted`. */
export interface ModelSetRequest {
  readonly role: ModelRole;
  readonly provider: ModelProvider;
  readonly options: ModelChoiceOptions;
  readonly allowHosted: boolean;
}

/**
 * Sets one role's model on the open engagement (`aa model set`, and the TUI's model picker): asks
 * what the options leave open (the model from the provider's own list for the role), checks the whole configuration at setup (the hosted gate first, so
 * an OS, P, S or TS engagement is refused with exit 2), stores a typed key in the OS keychain and
 * records `model.configured`, then warns of a hosted provider. Returns the models now in force.
 */
export async function setModel(
  opened: OpenEngagement,
  deps: CommandDeps,
  request: ModelSetRequest,
): Promise<Result<ModelConfigReport>> {
  const { config } = activeConfig(opened.log);
  const current = config[request.role];
  // The list is asked for under the gate the choice will be checked against: a hosted role is
  // allowed only by this request's `--allow-hosted`, as `withRole` records it.
  const listing = {
    role: request.role,
    policy: { ...engagementPolicy(opened), allowHosted: request.allowHosted },
    env: deps.env,
    inUse: current.provider === request.provider ? current.model : undefined,
  };
  const choice = await askModelChoice(request.provider, request.options, deps, listing);
  if (!choice.ok) return choice;
  const prepared = prepareConfig(
    config,
    request.role,
    choice.value,
    request.allowHosted,
    engagementPolicy(opened),
  );
  if (!prepared.ok) return prepared;
  const recorded = await recordConfig(prepared.value, opened.log, deps.keyStore);
  if (recorded.ok) warnHosted(prepared.value, deps.warn);
  return map(recorded, () => configReport(opened));
}

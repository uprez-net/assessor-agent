import {
  type AuditEvent,
  createLimiter,
  type KeyStorePort,
  type Limiter,
  type LlmPort,
  type ModelEndpoint,
  type ModelRole,
  map,
  parallelOf,
  type Result,
  sharedPer,
} from "@aa/core";
import { createLlmClient, type Environment, type RetryPolicy, resolveApiKey } from "@aa/llm";
import type { EngagementStore } from "@aa/store";
import type { OpenEngagement } from "#src/engagement/session.ts";
import { activeConfig, checkConfig, endpointPolicy, engagementPolicy } from "#src/model/config.ts";

export interface ModelClientDeps {
  readonly keyStore: KeyStorePort;
  readonly env: Environment;
  /** Model requests at once for this run (`--parallel N`, BUILD-SPEC Concurrency); 1 by default. */
  readonly parallel?: number | undefined;
  /** Set for work that can be stopped: once aborted, its model calls are cancelled (#302). */
  readonly signal?: AbortSignal | undefined;
}

export interface ModelClientOptions {
  readonly retry?: RetryPolicy;
  /** Sees each audit event before it is appended (`aa model test` reads the server's model). */
  readonly onEvent?: (event: AuditEvent) => void;
}

/** A model client and the endpoint it calls. */
export interface ModelClient {
  readonly port: LlmPort;
  readonly endpoint: ModelEndpoint;
}

/**
 * One queue of model requests per open engagement, chat and embeddings together, so jobs side by
 * side keep to one request at a time unless `--parallel` allows more (SR-9, #302).
 */
const engagementQueue = sharedPer<EngagementStore, Limiter>(createLimiter);

/**
 * A client for the engagement's configured model of `role` (`activeConfig`, which `aa model
 * set` writes), after the setup checks (`checkConfig`), with its key read from where the config
 * says (keychain or the named variable). `@aa/llm` checks the allow-list and the hosted gate again
 * before every call, and every call is audited in the engagement's log as the assessor's.
 */
export async function modelClient(
  engagement: OpenEngagement,
  role: ModelRole,
  deps: ModelClientDeps,
  options: ModelClientOptions = {},
): Promise<Result<ModelClient>> {
  const { config } = activeConfig(engagement.log);
  const policy = engagementPolicy(engagement);
  const checked = checkConfig(config, policy);
  if (!checked.ok) return checked;
  const endpoint = config[role];
  const apiKey = await resolveApiKey(endpoint, deps);
  if (!apiKey.ok) return apiKey;
  const client = createLlmClient({
    endpoint,
    role,
    apiKey: apiKey.value,
    policy: endpointPolicy(config, policy),
    audit: (event) => {
      options.onEvent?.(event);
      return engagement.log.append("assessor", event);
    },
    env: deps.env,
    // The client keeps to the local server's own slots too, when its list said (#265).
    parallel: parallelOf(deps.parallel),
    limiter: engagementQueue(engagement.store),
    signal: deps.signal,
    ...(options.retry !== undefined && { retry: options.retry }),
  });
  return map(client, (port) => ({ port, endpoint }));
}

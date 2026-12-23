import { dirname } from "node:path";
import {
  aaError,
  type CheckStatus,
  ModelEndpointUrl as EndpointSchema,
  err,
  type ModelEndpointUrl,
  type ModelInfo,
  type ModelProvider,
  ok,
  type Result,
  type SetupAnswers,
} from "@aa/core";
import { isHostedEndpoint, listModelInfo, providerProfile } from "@aa/llm";
import type { Env } from "#src/data-root.ts";
import { checkKeychain } from "#src/doctor/host-checks.ts";
import type { DoctorCheck, DoctorReport } from "#src/doctor/report.ts";
import { type DoctorDeps, runDoctor } from "#src/doctor/run.ts";
import { STARTUP_EXEC_PATH } from "#src/startup-exec-path.ts";

/** The model server setup checks: the provider, where it is, and whether it is hosted. */
export interface ServerChoice {
  readonly provider: ModelProvider;
  readonly endpoint: ModelEndpointUrl;
  readonly hosted: boolean;
}

/** What the model server answered. Setup never sends a key or any evidence. */
export interface ServerCheck extends ServerChoice {
  readonly status: CheckStatus;
  readonly detail: string;
  /** The models it offers, with their kind, limits and state, when it could be asked (#265). */
  readonly models: readonly ModelInfo[];
}

const NEEDS_ENDPOINT = aaError(
  "USER_INVALID_ARGUMENT",
  "This provider has no usual address: give its base URL with --endpoint",
);
const NEEDS_ALLOW_HOSTED = aaError(
  "USER_INVALID_ARGUMENT",
  "A hosted model provider needs --allow-hosted, and only NC engagements may use one (Amendment A1)",
);

/** The provider when none is chosen: llama.cpp's `llama-server` (docs/model-setup.md). */
export const DEFAULT_PROVIDER: ModelProvider = "llama-cpp";

/**
 * The server choice from the answers: the provider (llama.cpp when not given) at the endpoint
 * given, else at its usual or only address. A hosted one needs `--allow-hosted`.
 */
export function resolveServer(answers: SetupAnswers, allowHosted: boolean): Result<ServerChoice> {
  const provider = answers.provider ?? DEFAULT_PROVIDER;
  const base = providerProfile(provider).base;
  const url =
    base.kind === "pinned"
      ? base.url
      : (answers.endpoint ?? (base.kind === "default" ? base.url : undefined));
  if (url === undefined) return err(NEEDS_ENDPOINT);
  const endpoint = EndpointSchema.parse(url);
  const hosted = isHostedEndpoint(endpoint);
  if (hosted && !allowHosted) return err(NEEDS_ALLOW_HOSTED);
  return ok({ provider, endpoint, hosted });
}

/**
 * Whether the server is reachable and which models it offers: one `GET models` through
 * `@aa/llm`, under the strictest policy (top secret, no plain http to the LAN, nothing hosted), so
 * nothing is allowed here that an engagement would refuse. A hosted provider is not contacted at
 * all: setup holds no key, and `aa init` checks it for an NC engagement.
 */
export async function checkServer(choice: ServerChoice, env: Env): Promise<ServerCheck> {
  if (choice.hosted) {
    return {
      ...choice,
      status: "skipped",
      detail:
        "a hosted provider is not contacted by setup; aa init checks it with your API key, for NC engagements only",
      models: [],
    };
  }
  const listed = await listModelInfo(
    { provider: choice.provider, baseUrl: choice.endpoint },
    {
      policy: { classification: "TS", allowHosted: false, insecureLan: false },
      env,
      apiKey: null,
    },
  );
  if (!listed.ok) return { ...choice, status: "failed", detail: listed.error.message, models: [] };
  const { models } = listed.value;
  return {
    ...choice,
    status: "ok",
    detail: `reachable; it offers ${models.length} model${models.length === 1 ? "" : "s"}`,
    models,
  };
}

/** The OS keychain, as `aa doctor` checks it (through `packages/crypto`'s key store). */
export const checkSetupKeychain = (deps: Pick<DoctorDeps, "keyStore">): Promise<DoctorCheck> =>
  checkKeychain(deps.keyStore, process.platform);

/** `aa doctor --offline`, run in place. */
export const checkInstall = (deps: DoctorDeps, dataRoot: string): Promise<DoctorReport> =>
  runDoctor({ ...deps, offline: true, dataRoot });

/** The folder `aa` runs from. */
export const installedAt = (): string => dirname(STARTUP_EXEC_PATH);

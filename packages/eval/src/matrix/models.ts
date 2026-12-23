import type { AuditLog } from "@aa/audit";
import {
  type AuditEvent,
  aaError,
  type ChatReply,
  type Embedder,
  err,
  type LlmPort,
  type MatrixEntry,
  type ModelEndpoint,
  type ModelRole,
  memoryKeyStore,
  ok,
  type ProposalDraft,
  parallelOf,
  type Result,
  type StructuredChatRequest,
} from "@aa/core";
import {
  allowEndpoint,
  createLlmClient,
  type EndpointPolicy,
  type Environment,
  resolveApiKey,
} from "@aa/llm";
import type { EntryModels } from "#src/matrix/entry.ts";

export interface ModelDeps {
  readonly policy: EndpointPolicy;
  readonly env: Environment;
  readonly log: AuditLog;
  readonly dryRun: boolean;
  /** Model requests in flight at once (`--parallel N`); 1 by default. */
  readonly parallel?: number;
}

/** The endpoints an entry calls: its chat model and, when it has one, its embedding model. */
const endpointsOf = (entry: MatrixEntry): [ModelRole, ModelEndpoint][] =>
  entry.embeddings === null
    ? [["chat", entry.chat]]
    : [
        ["chat", entry.chat],
        ["embeddings", entry.embeddings],
      ];

/**
 * The endpoint allow-list and hosted gate for every endpoint of `entry`, checked for the whole
 * matrix before the pack is read, so a refused entry (a hosted endpoint without `allowHosted`,
 * plain http off the machine) stops the run with nothing sent. `@aa/llm` checks again per call.
 */
export function checkEntry(entry: MatrixEntry, policy: EndpointPolicy, env: Environment) {
  for (const [, endpoint] of endpointsOf(entry)) {
    const allowed = allowEndpoint(policy, endpoint, env, endpoint.apiKey.from !== "none");
    if (!allowed.ok) return allowed;
  }
  return ok(undefined);
}

const NO_MODEL = aaError("INTERNAL_MODEL_UNAVAILABLE", "A dry run calls no model");

/** What the dry run's stand-in model proposes for every control: nothing seen, nothing cited. */
const DRY_RUN_DRAFT: ProposalDraft = {
  outcome: "No visibility",
  evidenceQuality: "Poor",
  rationale: "Dry run: no model was asked.",
  citations: [],
};

/** A stand-in chat model for `--dry-run`: offline, it answers every control with the same draft. */
const dryRunChat = (async (request: Partial<StructuredChatRequest<unknown>>) => {
  const reply: ChatReply = {
    content: JSON.stringify(DRY_RUN_DRAFT),
    toolCalls: [],
    finishReason: "stop",
    promptTokens: null,
    completionTokens: null,
  };
  return ok(request.schema ? { ...reply, output: request.schema.parse(DRY_RUN_DRAFT) } : reply);
}) as LlmPort["chat"];

const DRY_RUN_MODELS = (entry: MatrixEntry): EntryModels => ({
  chat: {
    chat: dryRunChat,
    stream: async function* () {
      yield { type: "error", error: NO_MODEL };
    },
    embed: async () => err(NO_MODEL),
  },
  embeddings: null,
  provider: entry.chat.provider,
  model: entry.chat.model,
  serverVersion: () => "dry run, no model called",
});

/**
 * Spaces calls at least `ms` apart, for a provider's requests-per-minute limit. Each caller takes
 * its start time before it waits, so calls made in parallel get slots of their own.
 */
function pacer(ms: number): () => Promise<void> {
  let next = 0;
  return async () => {
    const start = Math.max(next, performance.now());
    next = start + ms;
    const wait = start - performance.now();
    if (wait > 0) await Bun.sleep(wait);
  };
}

/**
 * The entry's models over `@aa/llm`: each key read from where its endpoint says (an environment
 * variable named in the matrix; never printed), every call paced, checked against the allow-list
 * and the hosted gate, and audited in the engagement's log, where the chat server's reported
 * version is read from. `--dry-run` gets the offline stand-in and reads no key.
 */
export async function entryModels(
  entry: MatrixEntry,
  deps: ModelDeps,
): Promise<Result<EntryModels>> {
  if (deps.dryRun) return ok(DRY_RUN_MODELS(entry));
  let serverVersion: string | null = null;
  const audit = (event: AuditEvent) => {
    if (event.action === "model.called" && event.payload.role === "chat") {
      serverVersion = event.payload.serverVersion ?? serverVersion;
    }
    return deps.log.append("agent", event);
  };
  const gate = pacer(entry.minCallIntervalMs);
  const ports = new Map<ModelRole, LlmPort>();
  for (const [role, endpoint] of endpointsOf(entry)) {
    const keyStore = memoryKeyStore({ available: false });
    const apiKey = await resolveApiKey(endpoint, { keyStore, env: deps.env });
    if (!apiKey.ok) return apiKey;
    const client = createLlmClient({
      endpoint,
      role,
      apiKey: apiKey.value,
      policy: deps.policy,
      audit,
      env: deps.env,
      parallel: parallelOf(deps.parallel),
    });
    if (!client.ok) return client;
    const port = client.value;
    ports.set(role, {
      chat: (async (request: StructuredChatRequest<unknown>) => {
        await gate();
        return port.chat(request);
      }) as LlmPort["chat"],
      stream: port.stream,
      embed: async (request) => {
        await gate();
        return port.embed(request);
      },
    });
  }
  const chat = ports.get("chat") as LlmPort;
  const embedder: Embedder | undefined = ports.get("embeddings");
  return ok({
    chat,
    embeddings:
      embedder === undefined || entry.embeddings === null
        ? null
        : { port: embedder, model: entry.embeddings.model },
    provider: entry.chat.provider,
    model: entry.chat.model,
    serverVersion: () => serverVersion,
  });
}

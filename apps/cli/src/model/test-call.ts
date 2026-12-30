import {
  type AaError,
  type AuditEvent,
  aaError,
  err,
  type LlmPort,
  type ModelRole,
  type ModelTestReport,
  ok,
  type Result,
} from "@aa/core";
import { DEFAULT_RETRY } from "@aa/llm";
import type { OpenEngagement } from "#src/engagement/session.ts";
import { type ModelClientDeps, modelClient } from "#src/model/client.ts";
import { activeConfig, LOCAL_DEFAULT_MODEL } from "#src/model/config.ts";

/** The one synthetic prompt `aa model test` sends: no evidence, nothing about the engagement. */
const TEST_PROMPT = "Reply with the single word OK.";
const TEST_MAX_TOKENS = 16;
/** The one synthetic text `aa model test --role embeddings` embeds. */
const TEST_TEXT = "Synthetic test sentence.";

type CalledPayload = Extract<AuditEvent, { action: "model.called" }>["payload"];

/** One synthetic call to `role`'s model: the embeddings model's vector length, else null. */
async function call(port: LlmPort, role: ModelRole): Promise<Result<number | null>> {
  if (role === "embeddings") {
    const reply = await port.embed({ texts: [TEST_TEXT] });
    return reply.ok ? ok(reply.value.vectors[0]?.length ?? null) : reply;
  }
  const reply = await port.chat({
    messages: [{ role: "user", content: TEST_PROMPT }],
    maxTokens: TEST_MAX_TOKENS,
  });
  return reply.ok ? ok(null) : reply;
}

/**
 * The failure of a call on the configuration `aa init` left: llama.cpp serves the model it loaded
 * whatever name is asked, but Ollama and vLLM need the real name, so the error says how to give
 * it (#122).
 */
const onBaseline = (error: AaError): AaError =>
  aaError(
    error.code,
    `${error.message}. No model has been set yet: the engagement asks the server aa init named for model "${LOCAL_DEFAULT_MODEL}", which only llama.cpp's llama-server accepts; for Ollama or vLLM name the model with aa model set --provider ollama --model <name> (or vllm)`,
  );

/**
 * `aa model test`: one tiny synthetic call to the configured model of `role` (a prompt to the
 * chat model, or one text to the embeddings model), through the same checks as every call (setup
 * checks here, then `@aa/llm`'s allow-list and hosted gate), audited like any call. Reports the
 * round trip's latency, the model id the server reported and, for embeddings, the vector length.
 * The key is read from where the config says (keychain or the named variable), never printed.
 */
export async function runModelTest(
  engagement: OpenEngagement,
  role: ModelRole,
  deps: ModelClientDeps,
): Promise<Result<ModelTestReport>> {
  let called: CalledPayload | undefined;
  const client = await modelClient(engagement, role, deps, {
    retry: { ...DEFAULT_RETRY, tries: 1 },
    onEvent: (event) => {
      if (event.action === "model.called") called = event.payload;
    },
  });
  if (!client.ok) return client;
  const { port, endpoint } = client.value;
  const done = await call(port, role);
  if (!done.ok) return activeConfig(engagement.log).configured ? done : err(onBaseline(done.error));
  return ok({
    engagementId: engagement.manifest.id,
    role,
    provider: endpoint.provider,
    host: new URL(endpoint.baseUrl).host,
    model: endpoint.model,
    serverModel: called?.serverModel ?? null,
    // As audited: without the wait for other jobs' calls on the engagement (#302).
    latencyMs: called?.durationMs ?? 0,
    dimensions: done.value,
  });
}

import {
  AaErrorJson,
  type ApiKey,
  AuditEvent,
  aaError,
  checkAuditEvent,
  err,
  type Limiter,
  type LlmAuditSink,
  type LlmCallContext,
  LlmCallContextSnapshot,
  type ModelCallOutcome,
  type ModelEndpoint,
  type ModelRole,
  ok,
  parsePlainHttpUrl,
  type Result,
} from "@aa/core";
import { OpenAI } from "openai/client";
import { z } from "zod";
import { type AllowedEndpoint, allowEndpoint, type EndpointPolicy } from "#src/allow-list.ts";
import type { Environment } from "#src/api-key-lookup.ts";
import { CANCELLED, type CallFailure, classify, failure } from "#src/failure.ts";
import type { ProviderProfile } from "#src/provider-registry.ts";
import { type CallMeter, guardedFetch, newMeter } from "#src/transport.ts";
import type { ServerReport } from "#src/wire.ts";

/**
 * Our own retry (BUILD-SPEC): 3 tries with full jitter, for connection errors and 5xx, and for
 * 429 no sooner than its `Retry-After` (#266).
 */
export interface RetryPolicy {
  readonly tries: number;
  readonly baseDelayMs: number;
  /** Waits `ms`, or less: it must resolve as soon as `signal` (the caller's cancel) aborts. */
  readonly sleep: (ms: number, signal: AbortSignal | undefined) => Promise<void>;
  readonly random: () => number;
}

/** A wait that ends early, without throwing, when `signal` aborts. */
export function cancellableSleep(ms: number, signal: AbortSignal | undefined): Promise<void> {
  if (signal?.aborted === true) return Promise.resolve();
  return new Promise((resolve) => {
    const done = () => {
      clearTimeout(timer);
      signal?.removeEventListener("abort", done);
      resolve();
    };
    const timer = setTimeout(done, ms);
    signal?.addEventListener("abort", done, { once: true });
  });
}

export const DEFAULT_RETRY: RetryPolicy = {
  tries: 3,
  baseDelayMs: 500,
  sleep: cancellableSleep,
  random: Math.random,
};

/** Each attempt's limit, the whole stream included; a local model can be slow, so it is long. */
export const DEFAULT_TIMEOUT_MS = 120_000;

/** Everything a call needs, fixed when the client is made. */
export interface CallSettings {
  /** Which configured model this client calls; its audit entries record it. */
  readonly role: ModelRole;
  /** A frozen copy, so the request, the allow-list and the audit entry all read the same one. */
  readonly endpoint: Readonly<ModelEndpoint>;
  /** The endpoint provider's registry row. */
  readonly profile: ProviderProfile;
  readonly apiKey: ApiKey | null;
  readonly policy: EndpointPolicy;
  readonly audit: LlmAuditSink;
  readonly env: Environment;
  readonly timeoutMs: number;
  readonly retry: RetryPolicy;
  /** The queue this client's calls wait in, and how many may run at once when one starts. */
  readonly limiter: Limiter;
  readonly parallel: number | undefined;
}

/** One model call as its audit entry describes it. */
export interface CallSpec {
  readonly operation: "chat" | "stream" | "embed";
  readonly repair: boolean;
  /** From `fixContext`: read for the pre-check and again for the entry, so it must not change. */
  readonly context: LlmCallContextSnapshot | undefined;
  readonly signal: AbortSignal | undefined;
}

/** What a successful attempt learnt: the server's report and, for structured output, its verdict. */
export interface Observed {
  readonly report: ServerReport;
  readonly outcome: Extract<ModelCallOutcome, "ok" | "invalid_reply">;
}

/** Set once a stream has handed text to the caller: from then on a failure is not retried. */
export interface Progress {
  emitted: boolean;
}

export type Attempt<T> = (client: OpenAI, signal: AbortSignal, progress: Progress) => Promise<T>;

interface Settled<T> {
  readonly result: Result<T, CallFailure>;
  readonly attempts: number;
  /** Time spent waiting for a turn, which is no part of the call's duration. */
  readonly waitedMs: number;
}

/** The key the openai client is given. It is never sent: the transport sets the real header. */
const CLIENT_KEY = "set-by-transport";
const silent = () => undefined;
const SILENT_LOGGER = { error: silent, warn: silent, info: silent, debug: silent };

/**
 * The openai client for one call: chat completions only, its own retries off, every option it
 * would otherwise read from the environment (`OPENAI_*`) given, its logging off (it would print
 * requests), and the guarded transport as its `fetch`.
 */
const openaiClient = (allowed: AllowedEndpoint, settings: CallSettings, meter: CallMeter) =>
  new OpenAI({
    apiKey: CLIENT_KEY,
    adminAPIKey: null,
    organization: null,
    project: null,
    webhookSecret: null,
    baseURL: allowed.base,
    maxRetries: 0,
    timeout: settings.timeoutMs,
    fetch: guardedFetch(allowed, settings.apiKey, settings.profile.auth, meter),
    logLevel: "off",
    logger: SILENT_LOGGER,
  });

async function once<T>(
  client: OpenAI,
  settings: CallSettings,
  caller: AbortSignal | undefined,
  meter: CallMeter,
  attempt: Attempt<T>,
): Promise<Result<T, CallFailure>> {
  const timeout = AbortSignal.timeout(settings.timeoutMs);
  const signal = caller === undefined ? timeout : AbortSignal.any([caller, timeout]);
  const progress: Progress = { emitted: false };
  try {
    return ok(await attempt(client, signal, progress));
  } catch (thrown) {
    const failed = classify(thrown, meter, { caller, timeout, role: settings.role });
    return err(progress.emitted ? { ...failed, retryable: false } : failed);
  }
}

/**
 * The call's attempts, each in its own turn in the limiter (SR-9): the wait before a retry holds
 * up no other call, and a call cancelled while it waits for its turn ends at once.
 */
async function attemptAll<T>(
  settings: CallSettings,
  spec: CallSpec,
  meter: CallMeter,
  attempt: Attempt<T>,
): Promise<Settled<T>> {
  const carriesKey = settings.apiKey !== null;
  const allowed = allowEndpoint(settings.policy, settings.endpoint, settings.env, carriesKey);
  if (!allowed.ok)
    return { result: err(failure(allowed.error, "refused")), attempts: 0, waitedMs: 0 };
  const client = openaiClient(allowed.value, settings, meter);
  const { tries, baseDelayMs, sleep, random } = settings.retry;
  const cancelled = err(failure(CANCELLED, "cancelled"));
  const { baseUrl, facts } = settings.endpoint;
  let waitedMs = 0;
  for (let attempts = 1; ; attempts += 1) {
    const asked = performance.now();
    let started = false;
    const result = await settings.limiter.run<Result<T, CallFailure>>(
      () => {
        started = true;
        waitedMs += performance.now() - asked;
        return once(client, settings, spec.signal, meter, attempt);
      },
      {
        limit: settings.parallel,
        // Never more at once than the local server has slots for, when its list said (#265).
        group: { key: baseUrl, limit: facts?.serverSlots ?? Number.POSITIVE_INFINITY },
        cancel: { signal: spec.signal, result: () => cancelled },
      },
    );
    if (!started) {
      const queuedMs = performance.now() - asked;
      return { result, attempts: attempts - 1, waitedMs: waitedMs + queuedMs };
    }
    const again = !result.ok && result.error.retryable && attempts < tries && !spec.signal?.aborted;
    if (!again) return { result, attempts, waitedMs };
    const backoff = random() * baseDelayMs * 2 ** (attempts - 1);
    await sleep(Math.max(backoff, result.error.retryAfterMs ?? 0), spec.signal);
    if (spec.signal?.aborted) return { result: cancelled, attempts, waitedMs };
  }
}

const NOTHING_REPORTED: ServerReport = {
  serverModel: null,
  serverVersion: null,
  promptTokens: null,
  completionTokens: null,
};

function callEvent<T extends Observed>(
  settings: CallSettings,
  spec: CallSpec,
  meter: CallMeter,
  settled: Settled<T>,
  durationMs: number,
): AuditEvent {
  const { endpoint } = settings;
  const { result } = settled;
  return {
    action: "model.called",
    payload: {
      role: settings.role,
      operation: spec.operation,
      provider: endpoint.provider,
      host: parsePlainHttpUrl(endpoint.baseUrl)?.host ?? "invalid",
      model: endpoint.model,
      ...(result.ok ? result.value.report : NOTHING_REPORTED),
      promptVersion: spec.context?.promptVersion ?? null,
      chunkIds: [...(spec.context?.chunkIds ?? [])],
      ...(spec.context?.memoryItemIds !== undefined && {
        memoryItemIds: [...spec.context.memoryItemIds],
      }),
      repair: spec.repair,
      attempts: settled.attempts,
      requestBytes: meter.requestBytes,
      responseBytes: meter.responseBytes,
      durationMs,
      outcome: result.ok ? result.value.outcome : result.error.outcome,
    },
  };
}

const UNAUDITABLE = aaError(
  "USER_INVALID_ARGUMENT",
  "The model call's audit entry would not match its schema (prompt version, chunk ids or endpoint), so the call was not sent",
);
const AUDIT_FAILED = aaError("INTERNAL_IO", "The model call could not be written to the audit log");

/**
 * One frozen copy of the caller's context, taken once when `chat` or `stream` is called (a
 * structured call's repair turn reuses it): the pre-check and the entry both read it, so a
 * caller that changes its chunk id array mid-call changes neither. Its shape is checked here, at the port, so a value
 * the port's types do not allow (only a cast gets one in) is refused, not thrown on.
 */
export function fixContext(
  context: LlmCallContext | undefined,
): Result<LlmCallContextSnapshot | undefined> {
  if (context === undefined) return ok(undefined);
  const parsed = LlmCallContextSnapshot.safeParse(context);
  return parsed.success ? ok(parsed.data) : err(UNAUDITABLE);
}

/**
 * Checks, before anything is sent, every part of the call's audit entry that is fixed before the
 * request (endpoint, model, prompt version, chunk ids): the entry as it would be with the most
 * attempts, placeholder sizes and a placeholder outcome must pass the log's own check,
 * `checkAuditEvent`, redaction included. Otherwise the request could reach the server and its
 * entry then be refused by the log. That check is run here without the log's recovery-code
 * test, so it redacts more than the log; the entry must also parse unredacted, so no field
 * (such as the free-text host) passes only because redaction shortened it. Passing both means
 * the log, whose redaction falls between the two, accepts the entry.
 */
function auditable(settings: CallSettings, spec: CallSpec): boolean {
  const refused = err(failure(UNAUDITABLE, "refused"));
  const settled = { result: refused, attempts: settings.retry.tries, waitedMs: 0 };
  const event = callEvent(settings, spec, newMeter(), settled, 0);
  return AuditEvent.safeParse(event).success && checkAuditEvent(event).ok;
}

/** A `Result` as a sink returns it: `ok`, or an `AaError`. */
const SinkAnswer = z.union([
  z.object({ ok: z.literal(true) }),
  z.object({ ok: z.literal(false), error: AaErrorJson }),
]);

/**
 * The sink's answer. A sink that throws, or answers with anything but a `Result` (only a cast
 * gets one in), is a failed append; its message is not passed on.
 */
async function record(settings: CallSettings, event: AuditEvent): Promise<Result<unknown>> {
  let answer: unknown;
  try {
    answer = await settings.audit(event);
  } catch {
    return err(AUDIT_FAILED);
  }
  return SinkAnswer.safeParse(answer).success ? (answer as Result<unknown>) : err(AUDIT_FAILED);
}

/**
 * Runs one model call: the audit pre-check, the allow-list, then up to `tries` attempts, then
 * its audit entry (by size, chunk ids and token counts, never content). A call whose entry could
 * not be written is refused before it is sent. The entry is written whatever the outcome,
 * refusals included, and a failed append fails the call.
 */
export async function runCall<T extends Observed>(
  settings: CallSettings,
  spec: CallSpec,
  attempt: Attempt<T>,
): Promise<Result<T>> {
  if (!auditable(settings, spec)) return err(UNAUDITABLE);
  const asked = performance.now();
  const meter = newMeter();
  const settled = await attemptAll(settings, spec, meter, attempt);
  const durationMs = Math.round(performance.now() - asked - settled.waitedMs);
  const recorded = await record(settings, callEvent(settings, spec, meter, settled, durationMs));
  if (!recorded.ok) return recorded;
  return settled.result.ok ? ok(settled.result.value) : err(settled.result.error.error);
}

import { type AaError, aaError, type ModelCallOutcome, type ModelRole } from "@aa/core";
import { APIConnectionError, APIError } from "openai/core/error";
import { z } from "zod";
import type { CallMeter } from "#src/transport.ts";

/** Why one attempt failed, how the audit entry records it, and whether to try again. */
export interface CallFailure {
  readonly error: AaError;
  readonly outcome: ModelCallOutcome;
  readonly retryable: boolean;
  /** How long the provider asked to wait before the next try (HTTP 429 `Retry-After`). */
  readonly retryAfterMs?: number;
}

export const failure = (
  error: AaError,
  outcome: ModelCallOutcome,
  retryable = false,
): CallFailure => ({ error, outcome, retryable });

/** The longest `Retry-After` waited for; a provider that asks for longer fails the call at once. */
export const MAX_RETRY_AFTER_MS = 60_000;

/**
 * `Retry-After` in ms: a number of seconds or an HTTP date (RFC 9110), undefined when missing or
 * unreadable, and never below 0.
 */
export function retryAfterMs(
  value: string | null | undefined,
  now = Date.now(),
): number | undefined {
  if (value === null || value === undefined || value.trim() === "") return undefined;
  const text = value.trim();
  if (/^\d+$/.test(text)) return Number(text) * 1000;
  const at = Date.parse(text);
  return Number.isFinite(at) ? Math.max(0, at - now) : undefined;
}

export const CANCELLED = aaError("USER_CANCELLED", "The model call was cancelled");
const TIMED_OUT = aaError("INTERNAL_MODEL_UNAVAILABLE", "The model server did not answer in time");
const UNREACHABLE = aaError("INTERNAL_MODEL_UNAVAILABLE", "Could not connect to the model server");
/** A reply that parsed but cannot be used, and why, in words that carry none of its values. */
export class ReplyShapeError extends Error {
  override readonly name = "ReplyShapeError";
}

/** The most field problems an error message names. */
const MAX_PROBLEMS = 3;

/**
 * What each kind of zod problem means, in fixed words: zod's own messages can quote the reply (an
 * unknown key is named in its message), and a reply may quote evidence.
 */
const PROBLEM_KIND: Readonly<Record<z.core.$ZodIssue["code"], string>> = {
  invalid_type: "wrong type",
  too_big: "too big or too long",
  too_small: "too small or too short",
  invalid_format: "wrong format",
  not_multiple_of: "not an allowed step",
  unrecognized_keys: "has fields the schema does not allow",
  invalid_union: "matches none of the allowed forms",
  invalid_key: "has a key that is not allowed",
  invalid_element: "has an element that is not allowed",
  invalid_value: "not an allowed value",
  custom: "fails a check",
};

/** A path segment as the schema names it: an index, or a field name; anything else is hidden. */
const FIELD_NAME = /^[A-Za-z_][A-Za-z0-9_]{0,39}$/;
const segment = (key: PropertyKey): string =>
  typeof key === "number" || (typeof key === "string" && FIELD_NAME.test(key)) ? String(key) : "…";

/**
 * Why a reply failed its check, by field path and a fixed name for the kind of problem only, so no
 * reply text (which may quote evidence) reaches the message. Null for anything else thrown.
 */
export function replyProblem(thrown: unknown): string | null {
  if (thrown instanceof ReplyShapeError) return thrown.message;
  if (!(thrown instanceof z.ZodError)) return null;
  const problems = thrown.issues.slice(0, MAX_PROBLEMS).map((issue) => {
    const path = issue.path.map(segment).join(".");
    return `${path === "" ? "the reply" : path}: ${PROBLEM_KIND[issue.code]}`;
  });
  const more = thrown.issues.length - problems.length;
  return more > 0 ? `${problems.join("; ")}; and ${more} more` : problems.join("; ");
}

const ROLE_NAME: Readonly<Record<ModelRole, string>> = {
  chat: "chat model",
  embeddings: "embeddings model",
};

/**
 * The error for a reply of the `role` model that was not in the expected form, naming what was
 * wrong when that is known, so the assessor can tell which model and which part of its reply.
 */
export function replyInvalid(role: ModelRole, problem: string | null): AaError {
  const what = `The ${ROLE_NAME[role]} server's reply was not in the expected form`;
  return aaError("INTERNAL_MODEL_REPLY_INVALID", problem === null ? what : `${what} (${problem})`);
}
/** Why a structured reply was unusable, so a failed run says what to change. */
export const REPLY_CUT_OFF = aaError(
  "INTERNAL_MODEL_REPLY_INVALID",
  "The model reached its reply length limit before it finished the JSON reply; a reasoning model may have spent the limit on thinking",
);
export const REPLY_EMPTY = aaError(
  "INTERNAL_MODEL_REPLY_INVALID",
  "The model's reply had no text, even after one repair turn",
);
export const REPLY_OFF_SCHEMA = aaError(
  "INTERNAL_MODEL_REPLY_INVALID",
  "The model's reply did not match the JSON schema, even after one repair turn",
);

/**
 * HTTP 400: the server refused the request itself. The client asks once more with the schema as
 * a JSON-only instruction when the refused request carried `response_format: json_schema`
 * (#120), since a server marked as honouring it may still not.
 */
export const REQUEST_REFUSED = aaError(
  "INTERNAL_MODEL_UNAVAILABLE",
  "The model server refused the request (HTTP 400)",
);
/** HTTP 400 with `json_schema`, then again with the schema as an instruction. */
export const SCHEMA_REQUEST_REFUSED = aaError(
  "INTERNAL_MODEL_UNAVAILABLE",
  "The model server refused the request (HTTP 400), both with response_format json_schema and with the schema as a JSON-only instruction; check the model name and the server's request options",
);

/**
 * What an HTTP error status means, as hosted providers use it on their OpenAI-compatible
 * endpoints: 400 a request the server refused, 401 and 403 a key the provider refused (the
 * assessor fixes the key), 402 an account with no credit left (the Vercel AI Gateway), 404 a
 * model or path it does not serve (the assessor fixes the model name), 429 a rate limit or spent
 * quota, and anything else the server's own failure. 5xx is retried (BUILD-SPEC), and so is 429
 * after the wait its `Retry-After` asks for, up to `MAX_RETRY_AFTER_MS` (#266); 401, 402 and 403
 * fail at once.
 */
function httpError(status: number): AaError {
  if (status === 400) return REQUEST_REFUSED;
  if (status === 401 || status === 403) {
    return aaError(
      "USER_INVALID_ARGUMENT",
      `The model provider refused the API key (HTTP ${status}); check the key and its permissions`,
    );
  }
  if (status === 402) {
    return aaError(
      "USER_INVALID_ARGUMENT",
      "The model provider refused the call because the account has no credit left (HTTP 402); add credit or use another key",
    );
  }
  if (status === 404) {
    return aaError(
      "USER_NOT_FOUND",
      "The model provider does not serve this model or path (HTTP 404); check the model name",
    );
  }
  if (status === 429) {
    return aaError(
      "INTERNAL_MODEL_UNAVAILABLE",
      "The model provider's rate limit or quota was reached (HTTP 429); try again later",
    );
  }
  return aaError("INTERNAL_MODEL_UNAVAILABLE", `The model server answered with HTTP ${status}`);
}

const rateLimited = (waitMs: number) =>
  aaError(
    "INTERNAL_MODEL_UNAVAILABLE",
    `The model provider's rate limit was reached (HTTP 429) and it asks to wait ${Math.ceil(waitMs / 1000)} s; try again later or lower --parallel`,
  );

function httpFailure(status: number, headers: Headers | undefined): CallFailure {
  if (status !== 429) return failure(httpError(status), "http_error", status >= 500);
  const wait = retryAfterMs(headers?.get("retry-after"));
  if (wait !== undefined && wait > MAX_RETRY_AFTER_MS) {
    return failure(rateLimited(wait), "http_error");
  }
  return {
    ...failure(httpError(status), "http_error", true),
    ...(wait !== undefined && { retryAfterMs: wait }),
  };
}

/** What one attempt watches (the caller's signal and its own timeout), and whose model it calls. */
export interface AttemptSignals {
  readonly caller: AbortSignal | undefined;
  readonly timeout: AbortSignal;
  readonly role: ModelRole;
}

/**
 * Classifies what an attempt threw. A refusal the transport recorded comes first, then the
 * caller's cancel and the timeout (neither retried: a slow model would only be asked again), then
 * the client's errors: connection errors, HTTP 5xx and 429 are retryable (BUILD-SPEC, #266),
 * other HTTP statuses are not, and anything else is a reply we could not read, named by what was wrong.
 */
export function classify(thrown: unknown, meter: CallMeter, signals: AttemptSignals): CallFailure {
  if (meter.refusal !== undefined) return failure(meter.refusal, "refused");
  if (signals.caller?.aborted === true) return failure(CANCELLED, "cancelled");
  if (signals.timeout.aborted) return failure(TIMED_OUT, "timeout");
  if (thrown instanceof APIError && typeof thrown.status === "number") {
    return httpFailure(thrown.status, thrown.headers);
  }
  if (thrown instanceof APIConnectionError) return failure(UNREACHABLE, "connection_error", true);
  return failure(replyInvalid(signals.role, replyProblem(thrown)), "invalid_reply");
}

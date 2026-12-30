import { z } from "zod";
import { INSPECT_CUSTOM } from "#src/inspect.ts";

/** Process exit codes from the CLI contract (BUILD-SPEC Appendix B). */
export const EXIT_CODE = { success: 0, user: 1, security: 2, internal: 3 } as const;
export type ExitCode = (typeof EXIT_CODE)[keyof typeof EXIT_CODE];

type ErrorGroup = "USER" | "SECURITY" | "INTERNAL";

/**
 * Closed set of error codes. The prefix decides the exit code:
 * USER_* exits 1, SECURITY_* exits 2, INTERNAL_* exits 3.
 */
export const AaErrorCode = z.enum([
  "USER_INVALID_ARGUMENT",
  "USER_NOT_FOUND",
  "USER_ENGAGEMENT_LOCKED",
  "USER_CONFLICT",
  "USER_CANCELLED",
  "USER_ACCESS_REFUSED",
  "USER_KEY_REFUSED",
  "SECURITY_REFUSED",
  "SECURITY_ENDPOINT_NOT_ALLOWED",
  "SECURITY_HOSTED_PROVIDER_REFUSED",
  "SECURITY_TAMPER_DETECTED",
  "SECURITY_DECRYPT_FAILED",
  "SECURITY_LIMIT_EXCEEDED",
  "SECURITY_UPDATE_REFUSED",
  "SECURITY_CONNECTOR_REFUSED",
  "INTERNAL_UNEXPECTED",
  "INTERNAL_PARSE_FAILED",
  "INTERNAL_IO",
  "INTERNAL_KEYCHAIN_UNAVAILABLE",
  "INTERNAL_MODEL_UNAVAILABLE",
  "INTERNAL_MODEL_REPLY_INVALID",
  "INTERNAL_UPDATE_FAILED",
  "INTERNAL_CONNECTOR_FAILED",
  "INTERNAL_CONNECTOR_LIMITED",
] as const satisfies readonly `${ErrorGroup}_${string}`[]);
export type AaErrorCode = z.infer<typeof AaErrorCode>;

/**
 * The error carried by `Result` across package boundaries.
 * `message` is fixed, safe text written by us: never evidence text, file names or secrets.
 * `cause` is for debugging in memory only; it is non-enumerable, so JSON output never includes it,
 * and an `aaError()` value shows only `{ code, message }` in `console` and `Bun.inspect` output.
 * Crash paths still log errors through the logger, never with `console`.
 */
export interface AaError {
  readonly code: AaErrorCode;
  readonly message: string;
  readonly cause?: unknown;
}

/** The serialised form of an AaError, as printed by `--json`. */
export const AaErrorJson = z.strictObject({ code: AaErrorCode, message: z.string() });
export type AaErrorJson = z.infer<typeof AaErrorJson>;

/** An error as it is printed or stored: its code and fixed message, never its cause. */
export const errorJson = (error: AaError): AaErrorJson => ({
  code: error.code,
  message: error.message,
});

export function aaError(code: AaErrorCode, message: string, cause?: unknown): AaError {
  const error = { code, message };
  if (cause !== undefined) {
    Object.defineProperty(error, "cause", { value: cause, enumerable: false });
  }
  Object.defineProperty(error, INSPECT_CUSTOM, {
    value: (): AaErrorJson => ({ code, message }),
    enumerable: false,
  });
  return Object.freeze(error);
}

/** A security refusal (a hosted provider refused, say): it ends the run and exits 2. */
export const isSecurity = (error: Pick<AaError, "code">): boolean =>
  error.code.startsWith("SECURITY_");

/** A call ended because the assessor stopped the work: no failure of what was called. */
export const isCancelled = (error: Pick<AaError, "code">): boolean =>
  error.code === "USER_CANCELLED";

export function exitCodeFor(code: AaErrorCode): ExitCode {
  if (code.startsWith("USER_")) return EXIT_CODE.user;
  if (code.startsWith("SECURITY_")) return EXIT_CODE.security;
  return EXIT_CODE.internal;
}

import { REDACTED } from "#src/log-fields.ts";
import { labelledSecrets, urlPasswords, withoutSpans } from "#src/secret-values.ts";

/**
 * Shapes of secrets that must never be stored or printed in clear by accident (BUILD-SPEC P3 and
 * Amendment A1: API keys never reach logs or the audit log). Free text in an audit payload passes
 * through `redactSecretsDeep` before it is sealed, so a key pasted into a name or a note is kept
 * as `[redacted]`. Patterns are a backstop, not the main control: payloads are closed schemas with
 * no field for a key, a passphrase or a code, and an `ApiKey` serialises as `[redacted]` anyway.
 * Known gap, accepted for a backstop and to be stated in the threat model (P6-T5): a secret that
 * was encoded first (base64, URL encoding) is not recognised.
 */
const PRIVATE_KEY =
  /-----BEGIN [A-Z0-9 ]*PRIVATE KEY-----[\s\S]*?(?:-----END [A-Z0-9 ]*PRIVATE KEY-----|$)/g;

/** Where a token may start: not inside a word, or straight after an escape (`\n`) of raw JSON. */
const TOKEN_START = String.raw`(?:(?<!\w)|(?<=\\[nrtbf])|(?<=\\u[0-9a-fA-F]{4}))`;

const TOKENS = [
  // OpenAI, Anthropic (`sk-ant-`), OpenRouter (`sk-or-`) and other `sk-` keys.
  "sk-[A-Za-z0-9_-]{16,}",
  // Google API keys (Gemini), OAuth access tokens and OAuth client secrets.
  "AIza[0-9A-Za-z_-]{35}",
  String.raw`ya29\.[0-9A-Za-z._-]{20,}`,
  "GOCSPX-[0-9A-Za-z_-]{20,}",
  // AWS access key ids.
  String.raw`(?:AKIA|ASIA)[0-9A-Z]{16}\b`,
  // Azure client secrets.
  String.raw`[\w.~-]{3}\dQ~[\w.~-]{31,34}`,
  // GitHub tokens: classic, an app's (`ghs_` and a JWT since 2026) and fine-grained.
  "gh[pour]_[A-Za-z0-9]{36,}",
  String.raw`ghs_[\w.-]{36,}`,
  "github_pat_[A-Za-z0-9_]{20,}",
  // Vercel's personal, integration, app access, app refresh and API keys; Slack's tokens.
  "vc[piark]_[A-Za-z0-9]{20,}",
  "xox[abprs]-[A-Za-z0-9-]{10,}",
];

const SECRET_PATTERNS: readonly RegExp[] = [
  PRIVATE_KEY,
  new RegExp(`${TOKEN_START}(?:${TOKENS.join("|")})`, "g"),
  // The signature of an Azure shared access link, which is all it takes to use the link.
  /(?<=(?:[?&;]|\\u0026)sig=)[A-Za-z0-9%+/=_-]{20,}/gi,
  // An HTTP bearer token.
  /\bBearer\s+[A-Za-z0-9._~+/-]{16,}=*/gi,
];

/**
 * True if a candidate is a real recovery code (crypto's `isRecoveryCode` checks its checksum).
 * Without one, every candidate counts, which over-redacts runs of hex such as a digest and a year.
 */
export type RecoveryCodeCheck = (candidate: string) => boolean;

const RECOVERY_CODE_DIGITS = 68;
/** A run of hex digits with spaces or hyphens between them; digits and separators never overlap. */
const HEX_RUN = /[0-9A-F](?:[\s-]*[0-9A-F])*/gi;
const WORD_CHAR = /\w/;

/**
 * aa's own recovery code: 68 hex digits in any case, with any spaces or hyphens between them, as
 * crypto's `parseRecoveryCode` accepts, not inside a longer word. Every such window of a hex run
 * is a candidate, overlapping ones included, so a code next to other hex is still found.
 */
function redactRecoveryCodes(text: string, isRecoveryCode: RecoveryCodeCheck): string {
  const spans: [number, number][] = [];
  for (const run of text.matchAll(HEX_RUN)) {
    const digits = [...run[0].matchAll(/[0-9A-F]/gi)].map((digit) => run.index + digit.index);
    for (let first = 0; first + RECOVERY_CODE_DIGITS <= digits.length; first++) {
      const start = digits[first] as number;
      const end = (digits[first + RECOVERY_CODE_DIGITS - 1] as number) + 1;
      const bounded = !WORD_CHAR.test(text[start - 1] ?? " ") && !WORD_CHAR.test(text[end] ?? " ");
      if (bounded && isRecoveryCode(text.slice(start, end))) spans.push([start, end]);
    }
  }
  const merged: [number, number][] = [];
  for (const [start, end] of spans) {
    const last = merged.at(-1);
    if (last !== undefined && start <= last[1]) last[1] = Math.max(last[1], end);
    else merged.push([start, end]);
  }
  return withoutSpans(
    text,
    merged.map(([start, end]) => ({ start, end })),
  );
}

/** Every secret-shaped run in `text` (a key, a token, a URL's password); the redaction check uses it. */
export const secretMatches = (text: string): string[] => [
  ...SECRET_PATTERNS.flatMap((pattern) => [...text.matchAll(pattern)].map((match) => match[0])),
  ...urlPasswords(text).map(({ start, end }) => text.slice(start, end)),
];

/** `text` with every secret-shaped run replaced by `[redacted]`. */
export function redactSecrets(text: string, isRecoveryCode: RecoveryCodeCheck = () => true) {
  const noUrls = withoutSpans(text, urlPasswords(text));
  const noKeys = SECRET_PATTERNS.reduce(
    (redacted, pattern) => redacted.replace(pattern, REDACTED),
    noUrls,
  );
  return redactRecoveryCodes(noKeys, isRecoveryCode);
}

/**
 * `redactSecrets`, and the value after a credential's label too (`password = …`): what evidence
 * is shown with, so a finding never prints the secret it points at (FR-49, #141). The label stays,
 * so the assessor still sees what was there.
 */
export function maskSecrets(text: string, isRecoveryCode?: RecoveryCodeCheck): string {
  const redacted = redactSecrets(text, isRecoveryCode);
  return withoutSpans(redacted, labelledSecrets(redacted));
}

/** A plain object: an object literal, or one made with `Object.create(null)`. */
function isPlainObject(value: unknown): value is Record<string, unknown> {
  if (typeof value !== "object" || value === null) return false;
  const prototype: unknown = Object.getPrototypeOf(value);
  return prototype === Object.prototype || prototype === null;
}

/**
 * A copy of a JSON-like value with `redactSecrets` applied to every string in it, object keys
 * included; plain objects, null-prototype ones included, come back as plain objects. Values of
 * any other type are kept as they are.
 */
export function redactSecretsDeep(value: unknown, isRecoveryCode?: RecoveryCodeCheck): unknown {
  const deep = (inner: unknown) => redactSecretsDeep(inner, isRecoveryCode);
  if (typeof value === "string") return redactSecrets(value, isRecoveryCode);
  if (Array.isArray(value)) return value.map(deep);
  if (isPlainObject(value)) {
    return Object.fromEntries(
      Object.entries(value).map(([key, inner]) => [
        redactSecrets(key, isRecoveryCode),
        deep(inner),
      ]),
    );
  }
  return value;
}

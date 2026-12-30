import { REDACTED } from "#src/log-fields.ts";

/**
 * Stands where a password would be and is none: `[redacted]`, `${NAME}`, `{{name}}`, `$NAME`, `***`.
 * Its users heed letter case, so a password such as `$ecret` is not taken for a `$NAME`.
 */
const PLACEHOLDER = String.raw`\[redacted\]|\$?\{{1,2}[^{}\s]{0,64}\}{1,2}|\$[A-Z_]{1,64}\b|\*+`;

/**
 * The password in a URL (`postgres://user:password@host`), up to the last `@` before the path, or,
 * where it holds a raw `/`, `?` or `#`, up to the first `@`. Not a port (`host:8443/a@b`).
 */
const URL_PASSWORD = new RegExp(
  String.raw`(?<=\b[A-Za-z][A-Za-z0-9+.-]{1,30}://[^\s:/?#@"'<>[]{0,128}:)` +
    String.raw`(?!\d{1,5}[/?#,;|)\]}]|(?:${PLACEHOLDER})@)` +
    String.raw`(?:[^\s/?#"'<>]{1,4096}|[^\s"'<>]{1,256}?)(?=@)`,
  "g",
);

/** The password among a connection string's other settings (`Server=db;Password=…;`, `?password=…`). */
const CONNECTION_PASSWORD = new RegExp(
  String.raw`(?<=[;?&]\s{0,4}(?:[Pp]assword|PASSWORD|[Pp]wd|PWD)=)(?!(?:${PLACEHOLDER})(?:[;&\s"']|$))[^;&\s"']{1,256}`,
  "g",
);

/**
 * Shapes of secrets that must never be stored or printed in clear by accident (BUILD-SPEC P3 and
 * Amendment A1: API keys never reach logs or the audit log). Free text in an audit payload passes
 * through `redactSecretsDeep` before it is sealed, so a key pasted into a name or a note is kept
 * as `[redacted]`. Patterns are a backstop, not the main control: payloads are closed schemas with
 * no field for a key, a passphrase or a code, and an `ApiKey` serialises as `[redacted]` anyway.
 * Known gap, accepted for a backstop and to be stated in the threat model (P6-T5): a secret that
 * was encoded first (base64, URL encoding) is not recognised.
 */
const SECRET_PATTERNS: readonly RegExp[] = [
  /-----BEGIN [A-Z0-9 ]*PRIVATE KEY-----[\s\S]*?(?:-----END [A-Z0-9 ]*PRIVATE KEY-----|$)/g,
  // OpenAI, Anthropic (`sk-ant-`), OpenRouter (`sk-or-`) and other `sk-` keys.
  /\bsk-[A-Za-z0-9_-]{16,}/g,
  // Google API keys (Gemini), OAuth access tokens and OAuth client secrets.
  /\bAIza[0-9A-Za-z_-]{35}/g,
  /\bya29\.[0-9A-Za-z._-]{20,}/g,
  /\bGOCSPX-[0-9A-Za-z_-]{20,}/g,
  // AWS access key ids, and a secret access key after its name (it has no shape of its own), as
  // written in an .ini file, Terraform, XML, or JSON kept inside a JSON string.
  /\b(?:AKIA|ASIA)[0-9A-Z]{16}\b/g,
  /(?<=secret[\s_-]?(?:access[\s_-]?)?key\\{0,3}["']?(?:\s{0,8}[:=]>?\s{0,8}|>)\\{0,3}["']?)[0-9A-Za-z/+]{40,512}={0,2}/gi,
  // Azure client secrets, and the keys in storage and Service Bus connection strings.
  /(?<![\w.~-])[\w.~-]{3}\dQ~[\w.~-]{31,34}/g,
  /(?<=\b(?:Account|SharedAccess)Key=)[0-9A-Za-z/+]{40,}={0,2}/gi,
  URL_PASSWORD,
  CONNECTION_PASSWORD,
  // GitHub tokens: classic, an app's (`ghs_` and a JWT since 2026) and fine-grained; Vercel's
  // personal and integration tokens; Slack's.
  /\bgh[pour]_[A-Za-z0-9]{36,}/g,
  /\bghs_[\w.-]{36,}/g,
  /\bgithub_pat_[A-Za-z0-9_]{20,}/g,
  /\bvc[pi]_[A-Za-z0-9]{20,}/g,
  /\bxox[abprs]-[A-Za-z0-9-]{10,}/g,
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
  let redacted = "";
  let at = 0;
  for (const [start, end] of merged) {
    redacted += `${text.slice(at, start)}${REDACTED}`;
    at = end;
  }
  return redacted + text.slice(at);
}

/** Every secret-shaped run in `text` (a key, a token), in pattern order; the redaction check uses it. */
export const secretMatches = (text: string): string[] =>
  SECRET_PATTERNS.flatMap((pattern) => [...text.matchAll(pattern)].map((match) => match[0]));

/** `text` with every secret-shaped run replaced by `[redacted]`. */
export const redactSecrets = (text: string, isRecoveryCode: RecoveryCodeCheck = () => true) =>
  redactRecoveryCodes(
    SECRET_PATTERNS.reduce((redacted, pattern) => redacted.replace(pattern, REDACTED), text),
    isRecoveryCode,
  );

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

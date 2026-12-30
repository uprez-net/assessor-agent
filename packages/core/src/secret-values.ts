import { REDACTED } from "#src/log-fields.ts";

/**
 * Secrets known by what stands around them rather than by a shape of their own: a value after a
 * label (`password = …`, `"accountKey": "…"`), and the password in a URL. A small reader rather
 * than one pattern for each format, so quoting, spacing and separators are handled in one place.
 */

/** Where a secret stands in the text: from `start` up to `end`. */
export interface SecretSpan {
  readonly start: number;
  readonly end: number;
}

/** A labelled secret: its value's place, and where its label starts. */
export interface LabelledSecret extends SecretSpan {
  readonly labelStart: number;
}

/** A label anywhere in a name (`PGPASSWORD`, `storageAccountKey`), or a short one as a word of it. */
const LABEL = new RegExp(
  [
    "passw(?:or)?d|passphrase",
    String.raw`(?:api|access|account|secret|shared|private|signing|encryption)[\s_-]?key`,
    "pwd|secret|token|pin",
  ].join("|"),
  "gi",
);
const SHORT_LABEL = /^(?:pwd|secret|token|pin)$/i;

/** What may stand between a label and its value: `=`, `": "`, `>`, or `","value":"`. */
const SEPARATOR = new RegExp(
  String.raw`\\{0,3}["']?(?:[^\S\r\n]{0,80}(?:=>|[:=])|>|,?\s{1,80}value:|` +
    String.raw`,\s{0,80}\\{0,3}["']?value\\{0,3}["']?[^\S\r\n]{0,80}[:=])[^\S\r\n]{0,80}`,
  "iy",
);

/** The forms a value takes: escaped quotes, quotes, ODBC's braces, or bare text. */
const QUOTED: readonly RegExp[] = [
  /(\\{1,3}["'])((?:(?!\1)[^\r\n]){1,4096})\1/y,
  /(")((?:[^"\\\r\n]|\\.){1,4096})"/y,
  /(')((?:[^'\\\r\n]|\\.){1,4096})'/y,
  /(\{)([^{}"\r\n]{1,4096})\}/y,
];
const BARE = /()((?:[^\s"'<;\\]|(?<=\w)'(?=\w)|<(?!\/)|\\(?!["'nrt\\])){1,4096})/y;

/** What stands where a secret would be and is none: a template, a variable, a mask, a reference. */
const PLACEHOLDER =
  /^(?:\[redacted\]|\$?\{\{.*|\{\w*\}|\$\{[A-Za-z_][\w.]*\}|\$[A-Z_][A-Z0-9_]*|\$\(.*|%\w+%|\*+|<.*|(?:var|local|data|module|secrets|env|process\.env|os\.environ)[.[].*)$/s;

/** With only a label to go by, a value has letters and digits or symbols: not a word or a length. */
const looksSecret = (value: string) =>
  value.length >= 6 && /[A-Za-z]/.test(value) && /[\d\W_]/.test(value) && !/^\[.*\]$/.test(value);

/** True when a short label is a word of its own (`client_secret`, `clientSecret`), not in one (`mapping`). */
function standsAlone(text: string, at: number): boolean {
  const before = text[at - 1] ?? " ";
  return !/[A-Za-z]/.test(before) || (/[a-z]/.test(before) && /[A-Z]/.test(text[at] ?? ""));
}

/** The value that starts at `at`: its place, quotes and braces left out. */
function valueAt(text: string, at: number): SecretSpan | undefined {
  for (const form of [...QUOTED, BARE]) {
    form.lastIndex = at;
    const match = form.exec(text);
    if (match === null) continue;
    const start = at + (match[1] ?? "").length;
    return { start, end: start + (match[2] ?? "").length };
  }
  return undefined;
}

/** Every value in `text` that its label says is a secret, in order. */
export function labelledSecrets(text: string): LabelledSecret[] {
  const found: LabelledSecret[] = [];
  let done = 0;
  for (const label of text.matchAll(LABEL)) {
    const labelStart = label.index;
    if (labelStart < done || (SHORT_LABEL.test(label[0]) && !standsAlone(text, labelStart))) {
      continue;
    }
    SEPARATOR.lastIndex = labelStart + label[0].length;
    const separator = SEPARATOR.exec(text);
    const span = separator === null ? undefined : valueAt(text, SEPARATOR.lastIndex);
    if (span === undefined) continue;
    const bare = span.start === SEPARATOR.lastIndex;
    // A setting of a query string ends at `&`; one of a connection string may hold it.
    const setting = /([;?&])\s{0,4}$/.exec(
      text.slice(Math.max(0, labelStart - 5), labelStart),
    )?.[1];
    let value = text.slice(span.start, span.end);
    if (bare && setting !== undefined && setting !== ";") value = value.split("&")[0] ?? "";
    if (bare) value = value.replace(/[.,;)]+$/, "");
    if (value === "" || PLACEHOLDER.test(value)) continue;
    if (setting === undefined && !looksSecret(value)) continue;
    done = span.start + value.length;
    found.push({ labelStart, start: span.start, end: done });
  }
  return found;
}

/** `scheme://name:`, after which a URL holds a password, or a port. */
const URL_LOGIN = /\b([a-z][a-z0-9+.-]{1,30}):\/\/([^\s:/?#@"<>[]{0,128}):/gi;
const WEB_SCHEME = /^(?:https?|wss?|docker|oci)$/i;
const URL_REST = /[^\s"<>]{1,4096}/y;

/** Every password in a URL of `text`: up to the last `@` before the path, or past a raw `/`. */
export function urlPasswords(text: string): SecretSpan[] {
  const found: SecretSpan[] = [];
  for (const login of text.matchAll(URL_LOGIN)) {
    const start = login.index + login[0].length;
    URL_REST.lastIndex = start;
    const rest = URL_REST.exec(text)?.[0] ?? "";
    const [scheme = "", name = ""] = login.slice(1);
    const looksLikeHost = WEB_SCHEME.test(scheme) || /\.|^localhost$/i.test(name);
    const authority = rest.split(/[/?#]/, 1)[0] ?? "";
    const inAuthority = authority.lastIndexOf("@");
    const isPort =
      inAuthority > 0
        ? /^\d{1,5}[,;|)\]}&]/.test(authority)
        : /^(?:\d{1,5}|\{\w*\})?$/.test(authority);
    if (looksLikeHost && isPort) continue;
    const length = inAuthority > 0 ? inAuthority : rest.indexOf("@");
    const value = rest.slice(0, Math.max(0, length));
    if (value === "" || PLACEHOLDER.test(value) || rest.startsWith("@sha256:", length)) continue;
    found.push({ start, end: start + length });
  }
  return found;
}

/** `text` with each span replaced by `[redacted]`; spans are in order and do not overlap. */
export function withoutSpans(text: string, spans: readonly SecretSpan[]): string {
  let redacted = "";
  let at = 0;
  for (const { start, end } of spans) {
    redacted += `${text.slice(at, start)}${REDACTED}`;
    at = end;
  }
  return redacted + text.slice(at);
}

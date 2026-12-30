import { labelledSecrets, type SensitiveKind, secretMatches } from "@aa/core";

/**
 * What the redaction check looks for (FR-49, PRD task 14): secrets (keys and tokens of a known
 * shape, and a password or other credential written after its label) and personal information
 * (a mobile number, a personal email address, a home address, a date of birth, a tax file or
 * identity document number). It reads text a line at a time, so the export can run it on the
 * quotes it is about to write as well as on the evidence.
 */

/** One thing found: its kind, what it looks like, and the text to quote. */
export interface Sensitive {
  readonly kind: SensitiveKind;
  readonly what: string;
  /** A secret quotes the credential itself; personal information quotes its sentence. */
  readonly quote: string;
}

/** The account a credential belongs to, when the words before its label read as one (`svc-backup`). */
const ACCOUNT = /(?<![\w.@-])[A-Za-z0-9]+[._@-][\w.@-]*\s+$/;

const PERSONAL: readonly { readonly what: string; readonly pattern: RegExp }[] = [
  { what: "mobile number", pattern: /(?<!\d)(?:\+61\s?4|04)\d{2}[\s-]?\d{3}[\s-]?\d{3}(?!\d)/ },
  {
    what: "personal email address",
    pattern:
      /\b[\w.+-]+@(?:gmail|googlemail|outlook|hotmail|live|yahoo|icloud|bigpond|proton(?:mail)?)\.[a-z.]+/i,
  },
  { what: "home address", pattern: /\b(?:home|residential|personal|postal) address\b/i },
  { what: "date of birth", pattern: /\b(?:date of birth|DOB|born on)\b\W{0,3}\d/i },
  { what: "tax file number", pattern: /\b(?:tax file number|TFN)\b\W{0,3}\d/i },
  {
    what: "identity document number",
    pattern: /\b(?:passport|driver'?s? licen[cs]e)(?: number| no\.?)?\W{0,3}[A-Z]{0,2}\d{6,}/i,
  },
];

/** A field label that starts a line (`Investigation notes: `), left out of a sentence. */
const FIELD_LABEL = /^[A-Z][\w '()/-]{0,40}:\s+/;
const SENTENCE_END = /(?<=[.!?])\s+(?=[A-Z0-9"'])/;

/** The sentence of `line` that holds `text`. */
function sentenceOf(line: string, text: string): string {
  const body = line.replace(FIELD_LABEL, "");
  return body.split(SENTENCE_END).find((sentence) => sentence.includes(text)) ?? line;
}

function secretsIn(line: string): Sensitive[] {
  const keys = secretMatches(line).map((quote) => ({ what: "key or token", quote }));
  const credentials = labelledSecrets(line).map(({ labelStart, end }) => {
    const account = ACCOUNT.exec(line.slice(0, labelStart))?.[0] ?? "";
    return { what: "password", quote: line.slice(labelStart - account.length, end) };
  });
  return [...keys, ...credentials].map((found) => ({ kind: "secret", ...found }));
}

function personalIn(line: string): Sensitive[] {
  return PERSONAL.flatMap(({ what, pattern }) => {
    const match = pattern.exec(line);
    return match === null
      ? []
      : [{ kind: "personal-information" as const, what, quote: sentenceOf(line, match[0]) }];
  });
}

/** Every secret and piece of personal information in `text`, line by line. */
export function findSensitive(text: string): Sensitive[] {
  return text
    .split("\n")
    .map((line) => line.trim())
    .filter((line) => line !== "")
    .flatMap((line) => [...secretsIn(line), ...personalIn(line)]);
}

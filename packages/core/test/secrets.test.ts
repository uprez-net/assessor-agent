import { describe, expect, test } from "bun:test";
import fc from "fast-check";
import { REDACTED, redactSecrets, redactSecretsDeep, secretMatches } from "#src/index.ts";

/** Synthetic secrets of every shape the redactor knows (guardrail 10: none is real). */
const PLANTED = [
  "sk-test-PLANTED-a1t1-0000000000",
  "sk-ant-api03-PLANTEDplantedPLANTED",
  `AIzaSyPLANTED${"0".repeat(26)}`,
  "AKIAPLANTED000000000",
  `ghp_${"P".repeat(36)}`,
  `github_pat_${"P".repeat(22)}_${"0".repeat(59)}`,
  `ghs_123456_${"PLANTED.planted-_".repeat(30)}x`,
  `vcp_${"PLANTED0".repeat(3)}`,
  `vci_${"PLANTED0".repeat(3)}`,
  "xoxb-PLANTED-000000",
  `ya29.${"PLANTED0".repeat(4)}`,
  `GOCSPX-${"PLANTED0".repeat(3)}abcd`,
  `PLA8Q~${"PLANTED0".repeat(4)}`,
  "Bearer PLANTEDtoken.0000000000",
  "-----BEGIN PRIVATE KEY-----\nMC4CAQAwBQYDK2VwBCIEIPLANTED\n-----END PRIVATE KEY-----",
  Array.from({ length: 17 }, () => "ABCD").join("-"),
  // The same code as `parseRecoveryCode` also takes it: lowercase, unhyphenated, spaced.
  "abcd".repeat(17),
  Array.from({ length: 17 }, () => "abcd").join(" "),
  Array.from({ length: 17 }, () => "AB CD").join(" - "),
];

describe("secret redaction", () => {
  test.each(PLANTED)("removes %p wherever it sits in text", (secret) => {
    fc.assert(
      fc.property(fc.string(), fc.string(), (before, after) => {
        const redacted = redactSecrets(`${before} ${secret} ${after}`);
        expect(redacted).toContain(REDACTED);
        expect(redacted).not.toContain(secret);
      }),
    );
  });

  test("leaves ordinary text alone", () => {
    for (const text of ["Synthetic Pty Ltd", "ISM-1234 sk-short", "policies/patching.docx"]) {
      expect(redactSecrets(text)).toBe(text);
    }
  });

  test("reaches every string of a JSON value, keys included, and keeps other values", () => {
    const secret = PLANTED[0] as string;
    const value = { name: secret, list: [1, true, null, `x ${secret}`], [secret]: { n: 2 } };
    const redacted = JSON.stringify(redactSecretsDeep(value));
    expect(redacted).not.toContain(secret);
    expect(redactSecretsDeep(value)).toEqual({
      name: REDACTED,
      list: [1, true, null, `x ${REDACTED}`],
      [REDACTED]: { n: 2 },
    });
  });

  test("reaches into objects with a null prototype", () => {
    const secret = PLANTED[0] as string;
    const inner = Object.assign(Object.create(null) as Record<string, unknown>, { name: secret });
    const value = Object.assign(Object.create(null) as Record<string, unknown>, { inner });
    expect(JSON.stringify(redactSecretsDeep(value))).not.toContain(secret);
    expect(redactSecretsDeep(value)).toEqual({ inner: { name: REDACTED } });
  });

  test("leaves a SHA-256 hex digest alone (64 hex digits, shorter than a recovery code)", () => {
    const digest = "ab".repeat(32);
    expect(redactSecrets(`sha256 ${digest}`)).toBe(`sha256 ${digest}`);
  });
});

describe("recovery code redaction with a checksum check", () => {
  const CODE = Array.from({ length: 17 }, (_, n) => n.toString(16).padStart(4, "C"))
    .join("-")
    .toUpperCase();
  const HEX = CODE.replaceAll("-", "");
  /** A stand-in for crypto's `isRecoveryCode`: only CODE, in any case and spacing, is real. */
  const isPlanted = (candidate: string) => candidate.replace(/[\s-]/g, "").toUpperCase() === HEX;
  const digest = "ab".repeat(32);
  const uuid = "0193c0de-7a1b-7c2d-8e3f-0123456789ab";
  const LOOK_ALIKES = [
    `sha256 ${digest} 2026`,
    Array.from({ length: 9 }, (_, n) => `2026-12-${String(n + 10)}`).join(" "),
    `${uuid} ${uuid} 2026`,
    Array.from({ length: 17 }, () => "ABCD").join("-"),
  ];

  test.each(LOOK_ALIKES)("keeps hex that is not a real code: %p", (text) => {
    expect(redactSecrets(text, isPlanted)).toBe(text);
    expect(redactSecretsDeep({ [text]: [text] }, isPlanted)).toEqual({ [text]: [text] });
  });

  test.each(LOOK_ALIKES)("still redacts it with no check, as a backstop: %p", (text) => {
    expect(redactSecrets(text)).toContain(REDACTED);
  });

  test.each([
    CODE,
    HEX.toLowerCase(),
    CODE.replaceAll("-", " ").toLowerCase(),
    `${digest} ${CODE}`,
    `ABCD-${CODE}-2026`,
    `${CODE} ${digest}`,
  ])("redacts a real code in any form, next to other hex too: %p", (text) => {
    const redacted = redactSecrets(`name ${text} end`, isPlanted);
    expect(redacted).toContain(REDACTED);
    expect(redacted.replace(/[\s-]/g, "").toUpperCase()).not.toContain(HEX);
  });

  test("leaves a code inside a longer word alone, as parseRecoveryCode's caller would", () => {
    expect(redactSecrets(`x${HEX}`, isPlanted)).toBe(`x${HEX}`);
  });
});

describe("secrets known by what is around them", () => {
  const AWS = "PLANTED/planted+PLANTED/planted+PLANTED/";
  const STORAGE = `${"PLANTED0".repeat(10)}PLANTE==`;
  test.each([
    [`aws_secret_access_key = ${AWS}`, `aws_secret_access_key = ${REDACTED}`],
    [`{"SecretAccessKey":"${AWS}"}`, `{"SecretAccessKey":"${REDACTED}"}`],
    [`AWS_SECRET_ACCESS_KEY=${AWS}`, `AWS_SECRET_ACCESS_KEY=${REDACTED}`],
    [`Secret access key: ${AWS}`, `Secret access key: ${REDACTED}`],
    [`secret_key = "${AWS}"`, `secret_key = "${REDACTED}"`],
    [`<SecretAccessKey>${AWS}</SecretAccessKey>`, `<SecretAccessKey>${REDACTED}</SecretAccessKey>`],
    [`{\\"SecretAccessKey\\":\\"${AWS}\\"}`, `{\\"SecretAccessKey\\":\\"${REDACTED}\\"}`],
    [`AccountName=x;AccountKey=${STORAGE};`, `AccountName=x;AccountKey=${REDACTED};`],
    [`SharedAccessKey=${STORAGE}`, `SharedAccessKey=${REDACTED}`],
    ["postgres://app:PLANTED:pw@db:5432/x", `postgres://app:${REDACTED}@db:5432/x`],
    ["redis://:PLANTED@cache", `redis://:${REDACTED}@cache`],
    ["postgres://app:PL@NT3D@db:5432/x", `postgres://app:${REDACTED}@db:5432/x`],
    ["postgres://app:$ecret@db", `postgres://app:${REDACTED}@db`],
    ["postgres://app:PLAN/TED@db", `postgres://app:${REDACTED}@db`],
    ["postgres://app:PLANTED@db/x?to=a@b", `postgres://app:${REDACTED}@db/x?to=a@b`],
    [`https://x:${"PLANTED0".repeat(100)}@github.com/o`, `https://x:${REDACTED}@github.com/o`],
    ["Server=db;User ID=sa;Password=PLANTED1!;", `Server=db;User ID=sa;Password=${REDACTED};`],
    ["jdbc:x://db/x?user=a&password=PLANTED1", `jdbc:x://db/x?user=a&password=${REDACTED}`],
  ])("masks the value and keeps its label: %p", (text, masked) => {
    expect(redactSecrets(text)).toBe(masked);
    expect(secretMatches(masked)).toEqual([]);
  });

  test.each([
    "https://example.com:8443/a@b",
    "https://app.example.com:8443,alice@example.com",
    "https://[2001:db8::1]:8443/a@b",
    `postgres://app:\${DB_PASSWORD}@db`,
    "postgres://app:$DB_PASSWORD@db",
    "postgres://app:{{ password }}@db",
    "postgres://app:****@db",
    `Server=db;Password=\${DB_PASSWORD};`,
    "mailto:someone@example.com",
    `commit ${"ab12".repeat(10)}`,
    "The secret access key is rotated every 90 days",
  ])("leaves %p alone", (text) => {
    expect(redactSecrets(text)).toBe(text);
  });

  test("stays fast on a long text made to slow it down", () => {
    for (const piece of [
      "ab://",
      "ab://b:",
      "secretaccesskey   ",
      ":",
      "aB3",
      ";pwd=",
      "ab://b:c",
    ]) {
      const text = piece.repeat(200_000);
      const started = performance.now();
      redactSecrets(text);
      expect(performance.now() - started).toBeLessThan(5_000);
    }
  });
});

describe("secret matches", () => {
  test("names each key-shaped run, and nothing in ordinary text", () => {
    const key = PLANTED[0] as string;
    expect(secretMatches(`note ${key} end`)).toEqual([key]);
    expect(secretMatches("Synthetic Pty Ltd, ISM-1234 sk-short")).toEqual([]);
  });
});

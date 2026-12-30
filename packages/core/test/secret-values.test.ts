import { describe, expect, test } from "bun:test";
import { maskSecrets, REDACTED, redactSecrets, secretMatches } from "#src/index.ts";

/** Synthetic values only (guardrail 10: none is real). */
const AWS = "PLANTED/planted+PLANTED/planted+PLANTED/";
const STORAGE = `${"PLANTED0".repeat(10)}PLANTE==`;
const PAT = `github_pat_${"P".repeat(30)}`;
const R = REDACTED;

describe("a value after its label", () => {
  test.each([
    [`aws_secret_access_key = ${AWS}`, `aws_secret_access_key = ${R}`],
    [`aws_secret_access_key          = ${AWS}`, `aws_secret_access_key          = ${R}`],
    [`Secret access key: ${AWS}`, `Secret access key: ${R}`],
    [`secret_key = "${AWS}"`, `secret_key = "${R}"`],
    [`<SecretAccessKey>${AWS}</SecretAccessKey>`, `<SecretAccessKey>${R}</SecretAccessKey>`],
    [`{"SecretAccessKey":"${AWS}"}`, `{"SecretAccessKey":"${R}"}`],
    [`{\\"SecretAccessKey\\":\\"${AWS}\\"}`, `{\\"SecretAccessKey\\":\\"${R}\\"}`],
    [
      `{"name":"AWS_SECRET_ACCESS_KEY","value":"${AWS}"}`,
      `{"name":"AWS_SECRET_ACCESS_KEY","value":"${R}"}`,
    ],
    ["- name: DB_PASSWORD\n  value: PLANTED1", `- name: DB_PASSWORD\n  value: ${R}`],
    [`AccountName=x;AccountKey=${STORAGE};`, `AccountName=x;AccountKey=${R};`],
    [`{"accountKey":"${STORAGE}"}`, `{"accountKey":"${R}"}`],
    [`storageAccountKey=${STORAGE}`, `storageAccountKey=${R}`],
    ["PGPASSWORD=PLANTED1 psql", `PGPASSWORD=${R} psql`],
    ["clientSecret: 'PLANTED-1'", `clientSecret: '${R}'`],
    ["the password: PLANTED-1.", `the password: ${R}.`],
    ["password: Correct-Horse", `password: ${R}`],
    ["password: correct-horse", `password: ${R}`],
    ["token: Good/Night", `token: ${R}`],
    ["**Password:** Plant3d!x", `**Password:** ${R}`],
    ["**Password**: Plant3d!x", `**Password**: ${R}`],
    ["Password: **Plant3d!x**", `Password: **${R}**`],
    ["- `password`: `Plant3d!x`", `- \`password\`: \`${R}\``],
    ["| Password | Plant3d!x |", `| Password | ${R} |`],
    ["|Password|Plant3d!x|next|", `|Password|${R}|next|`],
    ['<add key="DbPassword" value="Plant3d!x"/>', `<add key="DbPassword" value="${R}"/>`],
    ["DB_PASSWORD_PROD=Plant3d!x", `DB_PASSWORD_PROD=${R}`],
    ["PASSWORD2=Plant3d!x", `PASSWORD2=${R}`],
    ["password: Plant;3d!x", `password: ${R}`],
    ["password: Abc123;Xy9!z and more", `password: ${R} and more`],
    ['password: Pl"ant3d!x', `password: ${R}`],
    ["password: Pl4nt!'!3d", `password: ${R}`],
    ['{"note":"password: Plant;3d!x"}', `{"note":"password: ${R}"}`],
    ['<a b="password=Plant3d!x"/>', `<a b="password=${R}"/>`],
  ])("is masked and its label kept: %p", (text, masked) => {
    expect(maskSecrets(text)).toBe(masked);
    expect(maskSecrets(masked)).toBe(masked);
  });

  test.each([
    ["Server=db;User ID=sa;Password=PLANTED1!;", `Server=db;User ID=sa;Password=${R};`],
    ["Password=PLANTED1;Server=db", `Password=${R};Server=db`],
    ["Server=db;Password = PLANTED1;", `Server=db;Password = ${R};`],
    ["host=db user=a password=PLANTED1", `host=db user=a password=${R}`],
    ["Server=db;Password=PL&NT3D;", `Server=db;Password=${R};`],
    ['Server=db;Password="PLANTED 1"', `Server=db;Password="${R}"`],
    ["Server=db;Password='PLANTED;1'", `Server=db;Password='${R}'`],
    ["Driver={SQL};Uid=sa;Pwd={MyP@ss1};", `Driver={SQL};Uid=sa;Pwd={${R}};`],
    ["Server=db;Password=letmein;", `Server=db;Password=${R};`],
    [`Server=db;Password=${"PLANTED0".repeat(200)};`, `Server=db;Password=${R};`],
    [
      "jdbc:x://db/x?user=a&password=PLANTED1&ssl=true",
      `jdbc:x://db/x?user=a&password=${R}&ssl=true`,
    ],
  ])("is masked in a connection string: %p", (text, masked) => {
    expect(maskSecrets(text)).toBe(masked);
  });

  test("keeps JSON inside a JSON string readable", () => {
    const inner = JSON.stringify({ conn: "Server=db;Password=PLANTED1" });
    const masked = maskSecrets(JSON.stringify({ note: inner }));
    expect(masked).not.toContain("PLANTED1");
    expect(JSON.parse(JSON.parse(masked).note)).toEqual({ conn: `Server=db;Password=${R}` });
  });

  test.each([
    "The secret access key is rotated every 90 days",
    "Password: required",
    "password length: 14",
    "mapping: a1-b2-c3",
    `Server=db;Password=\${DB_PASSWORD};`,
    "password = var.db_password",
    `password: \${{ secrets.DB_PASSWORD }}`,
    '"password": "{{ db_password }}"',
    "accessKeyId: not-a-secret-1",
    "PIN: 6-digit minimum",
    "Password: 14-character minimum",
    "| Password | 14-character minimum |",
    "Token: FIDO2/WebAuthn",
    "Token: hardware-backed",
    "Token: Phishing-resistant",
    "Reviewed; token: hardware",
    "Reviewed = yes\nChecked; token = hardware",
    'Password: "changed at least every 90 days"',
    "DB_PASSWORD_FILE=/run/secrets/db1",
    "password_length: at-least-14",
  ])("leaves %p alone", (text) => {
    expect(maskSecrets(text)).toBe(text);
  });
});

describe("the password in a URL", () => {
  test.each([
    ["postgres://app:PLANTED:pw@db:5432/x", `postgres://app:${R}@db:5432/x`],
    ["redis://:PLANTED@cache", `redis://:${R}@cache`],
    ["postgres://app:PL@NT3D@db:5432/x", `postgres://app:${R}@db:5432/x`],
    ["postgres://app:$ecret@db", `postgres://app:${R}@db`],
    ["postgres://app:PLAN/TED@db", `postgres://app:${R}@db`],
    ["postgres://app:2024#PLANTED@db/x", `postgres://app:${R}@db/x`],
    ["redis://default:12345/6@h", `redis://default:${R}@h`],
    ["mysql://root:PLAN'TED@h/x", `mysql://root:${R}@h/x`],
    [`postgres://app:\${DB_PASS:-PLANTED2}@db`, `postgres://app:${R}@db`],
    ["postgres://app:PLANTED@db/x?to=a@b", `postgres://app:${R}@db/x?to=a@b`],
    [`https://x:${"PLANTED0".repeat(100)}@github.com/o`, `https://x:${R}@github.com/o`],
  ])("is masked: %p", (text, masked) => {
    expect(redactSecrets(text)).toBe(masked);
    expect(secretMatches(masked)).toEqual([]);
  });

  test.each([
    "https://example.com:8443/a@b",
    "https://app.example.com:8443,alice@example.com",
    "https://[2001:db8::1]:8443/a@b",
    "https://h:{port}/users/a@b.com",
    "docker://alpine:3.19@sha256:abcd",
    `postgres://app:\${DB_PASSWORD}@db`,
    "postgres://app:$DB_PASSWORD@db",
    "postgres://app:{{ password }}@db",
    "postgres://app:****@db",
    "mailto:someone@example.com",
  ])("leaves %p alone", (text) => {
    expect(redactSecrets(text)).toBe(text);
  });
});

describe("tokens in awkward places", () => {
  test.each(["\\n", "\\t", "\\u0026", '"', "="])("is found straight after %p", (before) => {
    expect(redactSecrets(`{"log":"token${before}${PAT}"}`)).toBe(`{"log":"token${before}${R}"}`);
  });

  test("a shared access link loses its signature", () => {
    const link = "https://a.blob.core.windows.net/c?sv=2022&se=2027&sig=PLANTED%2Bplanted0123%3D";
    expect(redactSecrets(link)).toBe(link.replace(/sig=.*/, `sig=${R}`));
  });
});

test("masking stays fast on long texts made to slow it down", () => {
  const pieces = [
    "ab://",
    "ab://b:",
    "ab://b:c",
    "secretaccesskey   ",
    "password",
    ";pwd=",
    ':"',
    "\\",
  ];
  for (const piece of [...pieces, "password=a", 'password="', "sig=", "aB3"]) {
    const text = piece.repeat(Math.ceil(400_000 / piece.length));
    const started = performance.now();
    maskSecrets(text);
    expect(performance.now() - started, piece).toBeLessThan(5_000);
  }
});

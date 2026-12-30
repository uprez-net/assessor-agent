import { describe, expect, test } from "bun:test";
import fc from "fast-check";
import { mediaTypeForName, SOURCE_BUNDLE, type SourceFile, sourceBundle } from "#src/index.ts";
import { parseFileBytes } from "#src/registry.ts";
import { PROFILE_RULES } from "#src/source-profile/rules.ts";

async function profileOf(files: readonly SourceFile[]): Promise<string> {
  const bytes = new TextEncoder().encode(sourceBundle(files));
  const parsed = await parseFileBytes(bytes, SOURCE_BUNDLE);
  if (!parsed.ok) throw new Error(parsed.error.message);
  expect(parsed.value.mediaType).toBe(SOURCE_BUNDLE);
  return parsed.value.segments.map(({ text }) => text).join("\n");
}

describe("the security profile of source code", () => {
  test("quotes the line that shows each thing, with its file and number", async () => {
    const profile = await profileOf([
      { path: "src/hash.ts", text: 'import x from "y";\n  const h = await argon2.hash(p);\n' },
      { path: "Dockerfile", text: "FROM node:24\nUSER app\n" },
      { path: "client.py", text: "requests.get(url, verify=False)" },
      { path: ".github/workflows/ci.yml", text: "steps:\n  - run: bun test\n  - run: trivy fs ." },
    ]);
    expect(profile).toContain(
      "Sign-in: a password hashing function is named, in 1 file\n  src/hash.ts, line 2: const h = await argon2.hash(p);",
    );
    expect(profile).toContain(
      "Containers: the user a container runs as is set, in 1 file\n  Dockerfile, line 2: USER app",
    );
    expect(profile).toContain("client.py, line 1: requests.get(url, verify=False)");
    expect(profile).toContain(".github/workflows/ci.yml, line 2: - run: bun test");
    expect(profile).toContain(".github/workflows/ci.yml, line 3: - run: trivy fs .");
    expect(profile).toContain("Looked for, and not seen in these files:");
  });

  test("quotes five files at most and counts the rest", async () => {
    const files = Array.from({ length: 8 }, (_, n) => ({
      path: `${n}.ts`,
      text: "bcrypt\nbcrypt",
    }));
    const profile = await profileOf(files);
    expect(profile).toContain("is named, in 8 files");
    expect(profile).toContain("and in 3 more files");
    expect(profile).not.toContain("5.ts");
  });

  test("a rule kept to some files does not speak of others", async () => {
    expect(await profileOf([{ path: "notes.ts", text: "FROM here" }])).not.toContain("notes.ts");
  });

  test.each([
    ["Sign-in: a sign-in library", "a.ts", 'import { ClerkProvider } from "@clerk/nextjs";'],
    ["Sign-in: a sign-in library", "a.ts", '    "@auth/core": "1.0.0",'],
    ["Sign-in: a sign-in library", "a.ts", 'import NextAuth from "next-auth";'],
    ["Logging: a logging", "a.ts", 'import * as S from "@sentry/node";'],
    ["Infrastructure: public access", "a.bicep", "allowBlobPublicAccess: false"],
    ["Infrastructure: public access", "a.tf", "allow_blob_public_access = false"],
    ["Infrastructure: encryption", "a.bicep", "supportsHttpsTrafficOnly: true"],
    ["Infrastructure: backups", "a.bicep", "backupRetentionDays: 14"],
  ])("%s is seen in %s: %s", async (shown, path, text) => {
    const [seen = ""] = (await profileOf([{ path, text }])).split("Looked for");
    expect(seen).toContain(shown);
  });

  test.each([
    ["process.env.NODE_TLS_REJECT_UNAUTHORIZED = '0';", true],
    ['os.environ["NODE_TLS_REJECT_UNAUTHORIZED"] = "0"', true],
    ["NODE_TLS_REJECT_UNAUTHORIZED: 0", true],
    ["ENV NODE_TLS_REJECT_UNAUTHORIZED 0", true],
    ["NODE_TLS_REJECT_UNAUTHORIZED=1", false],
    ["delete process.env.NODE_TLS_REJECT_UNAUTHORIZED;", false],
    ['if (process.env.NODE_TLS_REJECT_UNAUTHORIZED === "0") throw e;', false],
  ])("%s switches certificate checks off: %p", async (text, off) => {
    const [seen = ""] = (await profileOf([{ path: "a.ts", text }])).split("Looked for");
    expect(seen.includes("checking of TLS certificates is switched off")).toBe(off);
  });

  test("odd characters and other files' marks do not stop it", async () => {
    const text = "\u007f\u0000 %PDF-1.7 bcrypt";
    expect(await profileOf([{ path: "a\n.ts", text }])).toContain("a .ts, line 1:");
  });

  test("no file name claims to be a bundle", () => {
    for (const name of ["a.ts", "a.json", "a.x-aa-source-bundle", "bundle"]) {
      expect(mediaTypeForName(name)).not.toBe(SOURCE_BUNDLE);
    }
  });

  test("fast-check: any code gives a profile, and names no file it was not given", async () => {
    await fc.assert(
      fc.asyncProperty(
        fc.array(
          fc.oneof(fc.string({ unit: "grapheme" }), fc.constantFrom("bcrypt f9.ts", "USER f1.ts")),
          { maxLength: 5 },
        ),
        async (texts) => {
          const files = texts.map((text, n) => ({ path: `f${n}.ts`, text }));
          // A quoted line may hold any text, a file's name too: only what a quote is cited to counts.
          const cited = [...(await profileOf(files)).matchAll(/^ {2}(.+?), line \d+: /gm)];
          const given = files.map(({ path }) => path);
          expect(
            cited.map(([, path]) => path).filter((path) => !given.includes(path ?? "")),
          ).toEqual([]);
        },
      ),
    );
  });

  test("a long hostile line is quick for every rule", () => {
    const lines = ["a ".repeat(250), "-".repeat(500), "aws_".repeat(125), '"'.repeat(500)];
    const from = performance.now();
    for (const { line } of PROFILE_RULES) for (const text of lines) line.test(text);
    expect(performance.now() - from).toBeLessThan(500);
  });
});

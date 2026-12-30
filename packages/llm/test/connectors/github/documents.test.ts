import { describe, expect, test } from "bun:test";
import fc from "fast-check";
import { documentsIn, groupsOf, mayBeCollected } from "#src/connectors/github/documents.ts";
import { MAX_DOCUMENT_BYTES } from "#src/connectors/github/table.ts";

const file = (path: string, sizeBytes = 10) => ({ path, blob: "c".repeat(40), sizeBytes });
const suggested = (...paths: string[]) => documentsIn(paths.map((p) => file(p))).map((f) => f.path);

describe("which files of a repository are documents", () => {
  test("documents about how a system is run and protected are", () => {
    const paths = [
      "README.md",
      "SECURITY",
      "apps/web/readme.txt",
      "architecture/overview.pdf",
      "docs/adr/0001-use-tls.md",
      "infra/backup-plan.docx",
      "notes/access control.md",
      "runbooks/restore.md",
    ];
    expect(suggested(...paths)).toEqual(paths.toSorted());
  });

  test("source code, data, other people's code and test data are not", () => {
    const paths = [
      "src/security.ts",
      "src/index.js",
      "docs/build.py",
      "docs/logo.png",
      "security.yaml",
      "node_modules/x/README.md",
      "vendor/y/SECURITY.md",
      "test/fixtures/policy.md",
      "src/notes.md",
      ".env",
    ];
    expect(suggested(...paths)).toEqual([]);
  });

  test("a path the assessor types is taken only for a document, whatever the language", () => {
    const taken = ["infra/notes.txt", "a/LOGIN.PNG", "SECURITY", "mail/approval.eml", "x.docx"];
    const refused = [
      ...["src/auth.ts", "a.py", "a.zig", "a.unheardof", "Makefile", "Dockerfile", "readme.py"],
      ...[".env", "settings.yaml", "package.json", "main.tf", "src.zip", "docs/", ""],
    ];
    expect(taken.filter(mayBeCollected)).toEqual(taken);
    expect(refused.filter(mayBeCollected)).toEqual([]);
  });

  test("an empty file or one over the limit is not", () => {
    expect(
      documentsIn([file("README.md", 0), file("SECURITY.md", MAX_DOCUMENT_BYTES + 1)]),
    ).toEqual([]);
  });

  test("groups keep every file once and stay within the most asked for", () => {
    const segment = fc.constantFrom("a", "b", "c", "d");
    const path = fc.array(segment, { minLength: 1, maxLength: 6 }).map((parts) => parts.join("/"));
    fc.assert(
      fc.property(
        fc.uniqueArray(path),
        fc.integer({ min: 1, max: 6 }),
        fc.integer({ min: 1, max: 9 }),
        (paths, most, largest) => {
          const files = paths.map((p) => file(p));
          const groups = groupsOf(files, most, largest);
          expect(new Set(groups.map(({ folder }) => folder)).size).toBeLessThanOrEqual(most);
          for (const group of groups) expect(group.files.length).toBeLessThanOrEqual(largest);
          const kept = groups.flatMap((group) => group.files.map((own) => own.path));
          expect(kept.toSorted()).toEqual(paths.toSorted());
          for (const group of groups)
            for (const { path: own } of group.files)
              expect(group.folder === "" || own.startsWith(`${group.folder}/`)).toBe(true);
        },
      ),
    );
  });
});

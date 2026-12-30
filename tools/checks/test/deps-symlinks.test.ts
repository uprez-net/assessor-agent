import { afterAll, describe, expect, test } from "bun:test";
import { mkdirSync, mkdtempSync, rmSync, symlinkSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { dirname, join, resolve } from "node:path";
import { checkDeps } from "#src/checks/deps.ts";
import { diskRepo } from "#src/repo.ts";
import { cleanFiles } from "./support.ts";

/** Each test gets its own clean repo on disk, because symlinks need a real file system. */
describe("check:deps follows symlinks on disk", () => {
  const dirs: string[] = [];
  afterAll(() => {
    for (const dir of dirs) rmSync(dir, { recursive: true, force: true });
  });

  const diskRepoWith = (files: Record<string, string>, links: Record<string, string>) => {
    const root = mkdtempSync(join(tmpdir(), "aa-deps-"));
    dirs.push(root);
    for (const [path, text] of Object.entries({ ...cleanFiles(), ...files })) {
      mkdirSync(dirname(join(root, path)), { recursive: true });
      writeFileSync(join(root, path), text);
    }
    for (const [path, target] of Object.entries(links)) {
      mkdirSync(dirname(join(root, path)), { recursive: true });
      const link = join(root, path);
      // A folder link needs no rights on Windows as a junction, which takes a full path.
      if (process.platform !== "win32") symlinkSync(target, link);
      else
        symlinkSync(
          resolve(dirname(link), target),
          link,
          target.endsWith(".ts") ? "file" : "junction",
        );
    }
    return diskRepo(root);
  };

  const STORE_AUDIT = { "packages/store/src/audit.ts": "export const writeAuditSeal = 1;\n" };
  const probe = (code: string) => ({ "packages/ingest/src/zz-probe.ts": code });
  const findings = (files: Record<string, string>, links: Record<string, string>) =>
    checkDeps(diskRepoWith({ ...STORE_AUDIT, ...files }, links)).violations.map(
      (v) => `${v.file} ${v.rule}`,
    );

  test("refuses ../node_modules into another workspace through bun's workspace link", () => {
    const links = { "packages/ingest/node_modules/@aa/store": "../../../store" };
    expect(findings(probe('import "../node_modules/@aa/store/src/audit.ts";\n'), links)).toEqual([
      "packages/ingest/src/zz-probe.ts deps/node-modules",
    ]);
  });

  test.each([
    ['import "./link/audit.ts";\n'],
    ['import "./link/audit";\n'],
    ['import "#src/link/audit.ts";\n'],
    ['import ".\\\\link\\\\audit.ts";\n'],
  ])("refuses a symlinked folder that leads to another workspace: %s", (code) => {
    const links = { "packages/ingest/src/link": "../../store/src" };
    expect(findings(probe(code), links)).toEqual([
      "packages/ingest/src/zz-probe.ts deps/relative-escape",
    ]);
  });

  test
    .skipIf(process.env.AA_NO_FILE_LINKS === "1")
    .each([['import "./audit.ts";\n'], ['import "./audit";\n'], ['import "./audit.js";\n']])(
    "refuses a symlinked file that leads to another workspace: %s",
    (code) => {
      const links = { "packages/ingest/src/audit.ts": "../../store/src/audit.ts" };
      expect(findings(probe(code), links)).toEqual([
        "packages/ingest/src/zz-probe.ts deps/relative-escape",
      ]);
    },
  );

  test("refuses a symlink that leads outside the repo", () => {
    const outside = mkdtempSync(join(tmpdir(), "aa-deps-outside-"));
    dirs.push(outside);
    writeFileSync(join(outside, "x.ts"), "export {};\n");
    const links = { "packages/ingest/src/out": outside };
    expect(findings(probe('import "./out/x.ts";\n'), links)).toEqual([
      "packages/ingest/src/zz-probe.ts deps/relative-escape",
    ]);
  });

  test("refuses a symlink into node_modules that the specifier does not name", () => {
    const files = { "packages/ingest/node_modules/zod/index.js": "export {};\n" };
    const links = { "packages/ingest/src/vendor": "../node_modules/zod" };
    expect(findings({ ...files, ...probe('import "./vendor/index.js";\n') }, links)).toEqual([
      "packages/ingest/src/zz-probe.ts deps/node-modules",
    ]);
  });

  test("refuses a symlink into a dist folder that the specifier does not name", () => {
    const files = { "packages/ingest/dist/x.ts": "export const x = 1;\n" };
    const links = { "packages/ingest/src/built": "../dist" };
    expect(findings({ ...files, ...probe('import "./built/x.ts";\n') }, links)).toEqual([
      "packages/ingest/src/zz-probe.ts deps/build-output",
    ]);
  });

  test.each([["."], [".."], ["../.."]])("fails closed on a symlink loop to %s", (target) => {
    const repo = diskRepoWith({}, { "packages/ingest/src/loop": target });
    expect(() => checkDeps(repo)).toThrow("symlink loop: packages/ingest/src/loop leads back to");
  });

  test.skipIf(process.env.AA_NO_FILE_LINKS === "1")(
    "refuses an exports key whose target is a symlink out of the workspace",
    () => {
      const manifest = JSON.parse(cleanFiles()["packages/ingest/package.json"] ?? "{}");
      const exports = { ".": "./src/index.ts", "./zz": "./src/zz.ts" };
      const files = {
        "packages/ingest/package.json": JSON.stringify({ ...manifest, exports }),
        "apps/cli/src/zz.ts": 'import { PACKAGE } from "@aa/ingest/zz";\n',
      };
      const links = { "packages/ingest/src/zz.ts": "../../store/src/index.ts" };
      expect(findings(files, links)).toEqual([
        "packages/ingest/package.json deps/resolution-config",
      ]);
    },
  );

  test("allows a symlink that stays inside the package", () => {
    const files = { "packages/ingest/src/real/x.ts": "export {};\n" };
    const links = { "packages/ingest/src/alias": "real" };
    expect(findings({ ...files, ...probe('import "./alias/x.ts";\n') }, links)).toEqual([]);
  });
});

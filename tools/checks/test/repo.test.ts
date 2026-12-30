import { afterAll, describe, expect, test } from "bun:test";
import { mkdirSync, mkdtempSync, rmSync, symlinkSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { dirname, join, resolve } from "node:path";
import { CHECKS } from "#src/checks/index.ts";
import { diskRepo } from "#src/repo.ts";
import { cleanFiles } from "./support.ts";

const REPO_ROOT = resolve(import.meta.dir, "../../..");
const CLI = resolve(import.meta.dir, "../src/cli.ts");

describe("the real repo", () => {
  test.each(Object.keys(CHECKS))("passes check:%s", (name) => {
    const check = CHECKS[name];
    expect(check?.(diskRepo(REPO_ROOT)).violations).toEqual([]);
  });
});

describe("cli", () => {
  const tmp = mkdtempSync(join(tmpdir(), "aa-checks-"));
  afterAll(() => rmSync(tmp, { recursive: true, force: true }));

  const write = (files: Record<string, string>) => {
    for (const [path, text] of Object.entries(files)) {
      mkdirSync(dirname(join(tmp, path)), { recursive: true });
      writeFileSync(join(tmp, path), text);
    }
  };
  const run = (...args: string[]) =>
    Bun.spawnSync(["bun", CLI, ...args], { stdout: "pipe", stderr: "pipe" });

  test("exits 0 on a clean repo and 1 with the violation on a planted one", () => {
    write(cleanFiles());
    expect(run("all", tmp).exitCode).toBe(0);
    write({ "packages/parse/src/leak.ts": 'import { Database } from "bun:sqlite";\n' });
    const result = run("location", tmp);
    expect(result.exitCode).toBe(1);
    expect(result.stdout.toString()).toContain("packages/parse/src/leak.ts:1  [location/sql]");
  });

  test("reports a symlink loop as a violation and exits 1", () => {
    const looped = mkdtempSync(join(tmpdir(), "aa-checks-loop-"));
    try {
      for (const [path, text] of Object.entries(cleanFiles())) {
        mkdirSync(dirname(join(looped, path)), { recursive: true });
        writeFileSync(join(looped, path), text);
      }
      symlinkSync(
        join(looped, "packages/core/src"),
        join(looped, "packages/core/src/loop"),
        "junction",
      );
      const result = run("deps", looped);
      expect(result.exitCode).toBe(1);
      expect(result.stdout.toString()).toContain("[check/error] symlink loop:");
    } finally {
      rmSync(looped, { recursive: true, force: true });
    }
  });

  test("reports a config file in the packages folder itself, not ENOTDIR", () => {
    const flat = mkdtempSync(join(tmpdir(), "aa-checks-flat-"));
    try {
      for (const [path, text] of Object.entries(cleanFiles())) {
        mkdirSync(dirname(join(flat, path)), { recursive: true });
        writeFileSync(join(flat, path), text);
      }
      writeFileSync(join(flat, "packages/tsconfig.json"), "{}\n");
      const result = run("deps", flat);
      expect(result.exitCode).toBe(1);
      expect(result.stdout.toString()).toContain(
        "packages/tsconfig.json  [deps/resolution-config]",
      );
      expect(result.stdout.toString()).not.toContain("check/error");
    } finally {
      rmSync(flat, { recursive: true, force: true });
    }
  });

  test("exits 2 on an unknown check", () => {
    const result = run("nope", tmp);
    expect(result.exitCode).toBe(2);
    expect(result.stderr.toString()).toContain("usage:");
  });
});

import { describe, expect, test } from "bun:test";
import { checkFileSize, countLines, MAX_LINES } from "#src/checks/file-size.ts";
import { memoryRepo } from "#src/repo.ts";
import { rulesOf } from "./support.ts";

const lines = (n: number) => "x\n".repeat(n);

describe("check:file-size", () => {
  test("counts lines without the final newline", () => {
    expect(countLines("")).toBe(0);
    expect(countLines("a")).toBe(1);
    expect(countLines("a\nb\n")).toBe(2);
  });

  test("passes at the limit and fails one line over, for each sized file type", () => {
    const report = checkFileSize(
      memoryRepo({
        "packages/core/src/at-limit.ts": lines(MAX_LINES),
        "packages/core/src/over.ts": lines(MAX_LINES + 1),
        "apps/cli/test/over.test.tsx": lines(MAX_LINES + 1),
        "tools/checks/README.md": lines(MAX_LINES + 1),
        "packages/core/package.json": lines(MAX_LINES + 1),
        "packages/core/src/script.js": lines(MAX_LINES + 1),
      }),
    );
    expect(report.violations.map((v) => v.file)).toEqual([
      "packages/core/package.json",
      "packages/core/src/over.ts",
      "packages/core/src/script.js",
      "apps/cli/test/over.test.tsx",
      "tools/checks/README.md",
    ]);
    expect(new Set(rulesOf(report))).toEqual(new Set(["file-size/too-long"]));
  });

  test("skips the desktop crate's build output by path, but not folders of the same name elsewhere", () => {
    const long = lines(MAX_LINES + 1);
    const report = checkFileSize(
      memoryRepo({
        "apps/desktop/src-tauri/gen/schemas/desktop-schema.json": long,
        "apps/desktop/src-tauri/target/debug/build/out.json": long,
        "apps/desktop/src/gen/table.ts": long,
        "packages/core/src/target/big.ts": long,
      }),
    );
    expect(report.violations.map((v) => v.file)).toEqual([
      "packages/core/src/target/big.ts",
      "apps/desktop/src/gen/table.ts",
    ]);
  });

  test("includes fixtures and tests (Amendment A1)", () => {
    const long = lines(MAX_LINES + 1);
    const report = checkFileSize(
      memoryRepo({
        "packages/eval/fixtures/big.json": long,
        "tools/checks/test/fixtures/big.ts": long,
        "packages/core/test/big.test.ts": long,
      }),
    );
    expect(report.violations.map((v) => v.file)).toEqual([
      "packages/core/test/big.test.ts",
      "packages/eval/fixtures/big.json",
      "tools/checks/test/fixtures/big.ts",
    ]);
  });

  test("skips node_modules, dist, docs, other file types and folders outside the roots", () => {
    const long = lines(MAX_LINES + 1);
    const report = checkFileSize(
      memoryRepo({
        "packages/core/node_modules/dep/index.js": long,
        "packages/core/dist/out.js": long,
        "docs/spec.md": long,
        "packages/core/src/data.csv": long,
        "docs/BUILD-SPEC.md": long,
        "bun.lock": long,
      }),
    );
    expect(report.violations).toEqual([]);
  });

  test("skips only the vendored ISM release folder of packages/assets (#84)", () => {
    const long = lines(MAX_LINES + 1);
    const report = checkFileSize(
      memoryRepo({
        "packages/assets/src/ism/2026.09.4/ISM_catalog.json": long,
        "packages/assets/src/other/big.json": long,
        "packages/controls/src/ism/big.json": long,
      }),
    );
    expect(report.violations.map((v) => v.file)).toEqual([
      "packages/assets/src/other/big.json",
      "packages/controls/src/ism/big.json",
    ]);
  });
});

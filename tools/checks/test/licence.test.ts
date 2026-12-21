import { describe, expect, test } from "bun:test";
import { checkLicence, declaredLicence } from "#src/checks/licence.ts";
import { ALLOWED_LICENCES } from "#src/licences.ts";
import { memoryRepo } from "#src/repo.ts";
import { licenceIds, satisfies } from "#src/spdx.ts";
import { rulesOf } from "./support.ts";

/** A bun.lock in Bun's text format (trailing commas included) listing the given entries. */
function lockfile(entries: Record<string, unknown[]>): string {
  const lines = Object.entries(entries).map(
    ([key, value]) => `    "${key}": ${JSON.stringify(value)},`,
  );
  return `{\n  "lockfileVersion": 1,\n  "packages": {\n${lines.join("\n")}\n  },\n}\n`;
}

const manifest = (name: string, licence: unknown) => JSON.stringify({ name, license: licence });

describe("satisfies", () => {
  test.each([
    ["MIT", true],
    ["(MIT OR GPL-3.0-or-later)", true],
    ["GPL-3.0-or-later OR MIT", true],
    ["(MIT AND Zlib)", true],
    ["MIT AND GPL-2.0-only", false],
    ["GPL-3.0-only", false],
    ["AGPL-3.0-only OR (MPL-2.0 AND MIT)", false],
    ["(Apache-2.0 OR MIT) AND BSD-3-Clause", true],
    ["Apache-2.0 WITH LLVM-exception", true],
    ["GPL-2.0-only WITH Classpath-exception-2.0", false],
    ["mit or isc", false],
    ["MIT or ISC", true],
    ["", false],
    ["(MIT", false],
    ["SEE LICENSE IN LICENSE.txt", false],
  ])("%p is %p", (expression, expected) => {
    expect(satisfies(expression, ALLOWED_LICENCES)).toBe(expected);
  });
});

describe("licenceIds", () => {
  test.each([
    ["MIT", ["MIT"]],
    ["(MIT OR Apache-2.0)", ["Apache-2.0", "MIT"]],
    ["MIT AND Zlib AND MIT", ["MIT", "Zlib"]],
    ["Apache-2.0 WITH LLVM-exception OR ISC", ["Apache-2.0", "ISC"]],
    ["MIT OR", []],
    ["", []],
  ])("%j names %j", (expression, expected) => {
    expect(licenceIds(expression)).toEqual(expected);
  });
});

describe("declaredLicence", () => {
  test("reads the license string, a {type} object or a legacy licenses array", () => {
    expect(declaredLicence({ license: "ISC" })).toBe("ISC");
    expect(declaredLicence({ license: { type: "MIT" } })).toBe("MIT");
    expect(declaredLicence({ licenses: [{ type: "MIT" }, { type: "Apache-2.0" }] })).toBe(
      "MIT OR Apache-2.0",
    );
    expect(declaredLicence({ name: "none" })).toBeUndefined();
  });
});

describe("check:licence", () => {
  test("passes when every installed package has an allowed licence, in both install layouts", () => {
    const repo = memoryRepo({
      "bun.lock": lockfile({
        "@aa/core": ["@aa/core@workspace:packages/core"],
        "@scope/isolated": ["@scope/isolated@1.0.0", "", {}, "sha512-x"],
        hoisted: ["hoisted@2.0.0", "", {}, "sha512-y"],
        "hoisted/nested": ["nested@3.0.0", "", {}, "sha512-z"],
        "only-mac": ["only-mac@1.0.0", "", { os: "darwin", cpu: "arm64" }, "sha512-w"],
      }),
      "node_modules/.bun/@scope+isolated@1.0.0+abc123/node_modules/@scope/isolated/package.json":
        manifest("@scope/isolated", "(MIT OR GPL-3.0-or-later)"),
      "node_modules/hoisted/package.json": manifest("hoisted", "BSD-3-Clause"),
      "node_modules/hoisted/node_modules/nested/package.json": manifest("nested", "(MIT AND Zlib)"),
    });
    const report = checkLicence(repo);
    expect(report.violations).toEqual([]);
    expect(report.summary).toContain("3 installed packages checked, 1 platform-specific");
  });

  test("fails on copyleft, missing, unknown and AND-with-copyleft licences", () => {
    const repo = memoryRepo({
      "bun.lock": lockfile({
        gpl: ["gpl@1.0.0", "", {}, ""],
        none: ["none@1.0.0", "", {}, ""],
        unknown: ["unknown@1.0.0", "", {}, ""],
        mixed: ["mixed@1.0.0", "", {}, ""],
      }),
      "node_modules/gpl/package.json": manifest("gpl", "GPL-3.0-only"),
      "node_modules/none/package.json": JSON.stringify({ name: "none" }),
      "node_modules/unknown/package.json": manifest("unknown", "SEE LICENSE IN LICENSE"),
      "node_modules/mixed/package.json": manifest("mixed", "MIT AND LGPL-2.1-only"),
    });
    const report = checkLicence(repo);
    expect(rulesOf(report)).toEqual(Array(4).fill("licence/not-allowed"));
    expect(report.violations.map((v) => v.message.split(" ")[0])).toEqual([
      "gpl@1.0.0",
      "none@1.0.0",
      "unknown@1.0.0",
      "mixed@1.0.0",
    ]);
  });

  test("applies a reviewed override only while the declared licence is unchanged", () => {
    const lock = lockfile({ duck: ["duck@0.1.12", "", {}, ""] });
    const withDeclared = (licence: string) =>
      checkLicence(
        memoryRepo({
          "bun.lock": lock,
          "node_modules/duck/package.json": manifest("duck", licence),
        }),
      );
    expect(withDeclared("BSD").violations).toEqual([]);
    expect(rulesOf(withDeclared("GPL-3.0-only"))).toEqual(["licence/not-allowed"]);
  });

  test("allows a reviewed exception only for its exact version and licence", () => {
    const at = (version: string, licence: string) =>
      checkLicence(
        memoryRepo({
          "bun.lock": lockfile({ "axe-core": [`axe-core@${version}`, "", {}, ""] }),
          "node_modules/axe-core/package.json": manifest("axe-core", licence),
        }),
      );
    expect(at("4.14.1", "MPL-2.0").violations).toEqual([]);
    expect(rulesOf(at("4.14.2", "MPL-2.0"))).toEqual(["licence/not-allowed"]);
    expect(rulesOf(at("4.14.1", "GPL-3.0-only"))).toEqual(["licence/not-allowed"]);
  });

  test("fails on a locked package that is not installed, or a missing bun.lock", () => {
    const missing = memoryRepo({ "bun.lock": lockfile({ ghost: ["ghost@1.0.0", "", {}, ""] }) });
    expect(rulesOf(checkLicence(missing))).toEqual(["licence/not-installed"]);
    expect(rulesOf(checkLicence(memoryRepo({})))).toEqual(["licence/lockfile"]);
  });
});

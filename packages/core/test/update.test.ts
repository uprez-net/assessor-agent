import { describe, expect, test } from "bun:test";
import fc from "fast-check";
import { desktopPackageFile, installerFile, signedReleaseOf } from "#src/release-files.ts";
import { compareVersions, ReleasedVersion } from "#src/schemas/update.ts";

const part = fc.nat(9999);
const version = fc.tuple(part, part, part).map((parts) => parts.join("."));

describe("release versions (decision 0014)", () => {
  test("numbers are compared as numbers, and a pre-release comes before its release", () => {
    expect(compareVersions("0.10.0", "0.9.9")).toBeGreaterThan(0);
    expect(compareVersions("0.6.2", "0.6.2")).toBe(0);
    expect(compareVersions("0.7.0-rc.1", "0.7.0")).toBeLessThan(0);
    expect(compareVersions("0.7.0", "0.7.0-rc.1")).toBeGreaterThan(0);
    expect(compareVersions("0.7.0-rc.1", "0.6.9")).toBeGreaterThan(0);
  });

  test("the order is total: reversing the arguments reverses the sign, and only equals tie", () => {
    fc.assert(
      fc.property(version, version, (a, b) => {
        expect(Math.sign(compareVersions(a, b)) + Math.sign(compareVersions(b, a))).toBe(0);
        expect(compareVersions(a, b) === 0).toBe(a === b);
      }),
    );
  });

  test("a published version is x.y.z only: no path, no pre-release", () => {
    for (const bad of ["1.2", "v1.2.3", "1.2.3-rc.1", "../1.2.3", "1.2.3/..", "1.2.3\n"]) {
      expect(ReleasedVersion.safeParse(bad).success).toBe(false);
    }
  });
});

describe("release file names", () => {
  test("each installer and desktop package is named for its version and platform", () => {
    expect(installerFile("0.7.0", "bun-darwin-arm64", "pkg")).toBe(
      "assessor-agent-0.7.0-darwin-arm64.pkg",
    );
    expect(desktopPackageFile("0.7.0", "bun-linux-x64", "rpm")).toBe(
      "assessor-agent-desktop-0.7.0-linux-x64.rpm",
    );
  });

  test("the signed note gives its version only in the release workflow's exact form", () => {
    const commit = "0".repeat(40);
    expect(signedReleaseOf(`assessor-agent 0.7.0 ${commit}`)).toBe("0.7.0");
    for (const other of [
      `assessor-agent 0.7.0`,
      `another 0.7.0 ${commit}`,
      `x assessor-agent 0.7.0 ${commit}`,
    ])
      expect(signedReleaseOf(other)).toBeUndefined();
  });
});

import { describe, expect, test } from "bun:test";
import { repo } from "#src/context.ts";
import { manifestVersion, VERSION_MANIFEST } from "#src/version.ts";
import {
  CLI_LOCK,
  CLI_MANIFEST,
  DESKTOP_VERSION_FILES,
  desktopVersionDrift,
  setVersionIn,
  setVersions,
  VERSION_FILES,
  versionIn,
} from "#src/version-files.ts";

const read = (path: string) => repo.readText(path);

/** The lines of `after` that differ from `before`. */
const changedLines = (before: string, after: string): string[] => {
  const old = before.split("\n");
  return after.split("\n").filter((line, i) => line !== old[i]);
};

describe("setVersionIn", () => {
  test("sets the version of the real CLI manifest and changes nothing else", () => {
    const text = read(VERSION_MANIFEST) ?? "";
    const set = setVersionIn(CLI_MANIFEST, text, "9.8.7");
    if (!set.ok) throw new Error(set.message);
    expect(manifestVersion(set.value)).toBe("9.8.7");
    expect(changedLines(text, set.value)).toEqual(['  "version": "9.8.7",']);
  });

  test("sets the CLI workspace's version in the real lockfile only", () => {
    const text = read(CLI_LOCK.path) ?? "";
    const set = setVersionIn(CLI_LOCK, text, "9.8.7");
    if (!set.ok) throw new Error(set.message);
    expect(changedLines(text, set.value)).toEqual(['      "version": "9.8.7",']);
    expect(set.value).toContain('"name": "@aa/cli",\n      "version": "9.8.7"');
  });

  test("each desktop file has its version set on one line and nothing else", () => {
    for (const file of DESKTOP_VERSION_FILES) {
      const text = read(file.path) ?? "";
      const set = setVersionIn(file, text, "9.8.7");
      if (!set.ok) throw new Error(set.message);
      expect(versionIn(file, set.value)).toBe("9.8.7");
      expect(changedLines(text, set.value)).toHaveLength(1);
    }
  });

  test("refuses a file with no version where it should be", () => {
    expect(setVersionIn(CLI_MANIFEST, '{ "name": "x" }', "1.0.0").ok).toBe(false);
    expect(setVersionIn(CLI_LOCK, '{ "workspaces": {} }', "1.0.0").ok).toBe(false);
    for (const file of DESKTOP_VERSION_FILES)
      expect(setVersionIn(file, "", "1.0.0").ok).toBe(false);
  });
});

describe("setVersions", () => {
  test("sets every version file, both workspaces of bun.lock included", () => {
    const set = setVersions("9.8.7", read);
    if (!set.ok) throw new Error(set.message);
    for (const file of VERSION_FILES)
      expect(versionIn(file, set.value.get(file.path) ?? "")).toBe("9.8.7");
    expect(desktopVersionDrift("9.8.7", (path) => set.value.get(path))).toEqual([]);
  });
});

describe("the desktop app's version", () => {
  test("equals the CLI's in this tree: one release, one version", () => {
    const version = manifestVersion(read(VERSION_MANIFEST) ?? "") ?? "";
    expect(desktopVersionDrift(version, read)).toEqual([]);
  });

  test("a Windows checkout's CRLF line ends still read and set", () => {
    for (const file of DESKTOP_VERSION_FILES) {
      const crlf = (read(file.path) ?? "").replaceAll("\n", "\r\n");
      const set = setVersionIn(file, crlf, "9.8.7");
      if (!set.ok) throw new Error(set.message);
      expect(versionIn(file, set.value)).toBe("9.8.7");
      expect(set.value.replaceAll("\r\n", "")).not.toContain("\n");
    }
  });

  test("a desktop file left behind is named", () => {
    const behind = (path: string) =>
      path === "apps/desktop/src-tauri/tauri.conf.json"
        ? (read(path) ?? "").replace(/"version": "[^"]*"/, '"version": "0.0.1"')
        : read(path);
    const version = manifestVersion(read(VERSION_MANIFEST) ?? "") ?? "";
    expect(desktopVersionDrift(version, behind)).toEqual([
      `apps/desktop/src-tauri/tauri.conf.json gives the desktop app version 0.0.1, not the CLI's ${version}`,
    ]);
  });
});

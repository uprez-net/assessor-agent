import { describe, expect, test } from "bun:test";
import { readFileSync } from "node:fs";
import { join } from "node:path";

const ROOT = join(import.meta.dir, "..", "..", "..");
const read = (path: string) => readFileSync(join(ROOT, path), "utf8");
const jsonVersion = (path: string) => (JSON.parse(read(path)) as { version: string }).version;

/** The app checks at start that the engine is its own version, so the files must never drift. */
describe("the desktop app's version", () => {
  test("is the CLI's version in package.json, tauri.conf.json, Cargo.toml and Cargo.lock", () => {
    const cli = jsonVersion("apps/cli/package.json");
    expect(jsonVersion("apps/desktop/package.json")).toBe(cli);
    expect(jsonVersion("apps/desktop/src-tauri/tauri.conf.json")).toBe(cli);
    const cargo = read("apps/desktop/src-tauri/Cargo.toml").match(/^version = "([^"]+)"/m)?.[1];
    expect(cargo).toBe(cli);
    const lock = read("apps/desktop/src-tauri/Cargo.lock").match(
      /name = "assessor-agent-desktop"\nversion = "([^"]+)"/,
    )?.[1];
    expect(lock).toBe(cli);
  });
});

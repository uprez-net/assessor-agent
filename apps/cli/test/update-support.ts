import { readFileSync } from "node:fs";
import { join } from "node:path";
import { aaError, err, ok, type PublishedRelease, type ReleaseSource } from "@aa/core";
import type { InstallerCommand, InstallerOptions } from "@aa/sandbox";
import type { UpdateHost } from "#src/update/host.ts";
import type { Installed } from "#src/update/installed.ts";

/**
 * A synthetic release, 9.9.9, whose `SHA256SUMS` was signed by minisign 2 with a throwaway key
 * (`test-key.pub`): each installer's bytes are its own name, so tests need no large files.
 */
const DIR = join(import.meta.dir, "fixtures", "update");
export const NEXT = "9.9.9";
export const TEST_KEY = readFileSync(join(DIR, "test-key.pub"), "utf8").split("\n")[1] ?? "";
const encoder = new TextEncoder();

export const signedFile = (version: string, file: string): Uint8Array =>
  new Uint8Array(readFileSync(join(DIR, `v${version}`, file)));
export const installerBytes = (file: string): Uint8Array =>
  encoder.encode(`synthetic installer: ${file}`);

const INSTALLERS = new TextDecoder()
  .decode(signedFile(NEXT, "SHA256SUMS"))
  .trim()
  .split("\n")
  .map((line) => line.slice(66));

export const release = (
  version: string,
  files: readonly string[] = [...INSTALLERS, "SHA256SUMS", "SHA256SUMS.minisig"],
): PublishedRelease => ({
  version,
  publishedAt: "2026-12-20T00:00:00Z",
  notes: `### Added\n\n- What ${version} brings`,
  files: new Map(files.map((file) => [file, 1_000])),
});

export const LINUX: Installed = {
  format: "sh",
  target: "bun-linux-x64",
  system: false,
  desktop: false,
};

export interface FakeHost extends UpdateHost {
  /** Every file downloaded, in order. */
  readonly asked: string[];
  /** Every installer run or started, with its files' bytes as they were then. */
  readonly installs: { command: InstallerCommand; options: InstallerOptions; bytes: string }[];
  readonly listed: () => number;
}

export interface FakeOptions {
  readonly releases?: readonly PublishedRelease[];
  readonly installed?: Installed | null;
  /** Changes a file as it is served, as a tampered release would. */
  readonly serve?: (file: string, bytes: Uint8Array) => Uint8Array;
  readonly installer?: "works" | "fails";
  readonly offline?: boolean;
}

const OFFLINE = aaError("INTERNAL_UPDATE_FAILED", "GitHub could not be reached");
const FAILED = aaError("INTERNAL_UPDATE_FAILED", "The installer did not finish");

/** A computer with `aa` 0.6.0 installed, the release above on "GitHub", and no real installer. */
export function fakeHost(options: FakeOptions = {}): FakeHost {
  const { releases = [release(NEXT)], serve = (_file, bytes) => bytes } = options;
  const asked: string[] = [];
  const installs: FakeHost["installs"] = [];
  let listed = 0;
  const source: ReleaseSource = {
    async list() {
      listed += 1;
      return options.offline === true ? err(OFFLINE) : ok(releases);
    },
    async download({ file, write }) {
      asked.push(file);
      const bytes = file.startsWith("SHA256SUMS") ? signedFile(NEXT, file) : installerBytes(file);
      await write(serve(file, bytes));
      return ok(undefined);
    },
  };
  const install = (command: InstallerCommand, given: InstallerOptions) => {
    const file = command.find((part) => part.includes(`-${NEXT}-`)) ?? "";
    installs.push({ command, options: given, bytes: readFileSync(file, "utf8") });
    return options.installer === "fails" ? err(FAILED) : ok(undefined);
  };
  return {
    releases: source,
    publicKey: TEST_KEY,
    current: "0.6.0",
    installed: () => (options.installed === undefined ? LINUX : options.installed),
    exists: () => true,
    root: false,
    run: async (command, given) => install(command, given),
    start: install,
    asked,
    installs,
    listed: () => listed,
  };
}

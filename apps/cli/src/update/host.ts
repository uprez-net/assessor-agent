import { existsSync, readFileSync, realpathSync } from "node:fs";
import { homedir } from "node:os";
import type { ProductVersion, ReleaseSource, Result } from "@aa/core";
import { githubReleases } from "@aa/llm";
import {
  type InstallerCommand,
  type InstallerOptions,
  queryPackages,
  runInstaller,
  startInstaller,
} from "@aa/sandbox";
import type { Env } from "#src/data-root.ts";
import { STARTUP_EXEC_PATH } from "#src/startup-exec-path.ts";
import { type Installed, installedAs } from "#src/update/installed.ts";
import { RELEASE_PUBLIC_KEY } from "#src/update/release-key.ts";
import { VERSION } from "#src/version.ts";

/** What updating uses outside the CLI: the releases, this install, and the system's installer. */
export interface UpdateHost {
  readonly releases: ReleaseSource;
  readonly publicKey: string;
  readonly current: ProductVersion;
  /** How this copy was installed; null when no installer put it here. */
  installed(): Installed | null;
  readonly exists: (path: string) => boolean;
  /** True when this process already runs as root. */
  readonly root: boolean;
  readonly run: (command: InstallerCommand, options: InstallerOptions) => Promise<Result<void>>;
  readonly start: (command: InstallerCommand, options: InstallerOptions) => Result<void>;
}

function readText(path: string): string | undefined {
  try {
    return readFileSync(path, "utf8");
  } catch {
    return undefined;
  }
}

/** `path` with its links resolved, or as given when it cannot be. */
function resolved(path: string): string {
  try {
    return realpathSync(path);
  } catch {
    return path;
  }
}

/** This computer. Nothing here reaches the network until a caller asks for the releases. */
export const systemUpdateHost = (env: Env): UpdateHost => ({
  releases: githubReleases(),
  publicKey: RELEASE_PUBLIC_KEY,
  current: VERSION,
  installed: () =>
    installedAs({
      execPath: resolved(STARTUP_EXEC_PATH),
      platform: process.platform,
      env,
      home: resolved(homedir()),
      exists: existsSync,
      readText,
      query: (command) => queryPackages(command, env),
    }),
  exists: existsSync,
  root: process.getuid?.() === 0,
  run: runInstaller,
  start: startInstaller,
});

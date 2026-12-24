import { aaError, err, ok, type Result } from "@aa/core";

/**
 * Starts the operating system's own installer for a verified release (decision 0014). It lives
 * here because this is the one package that may start a process (decision 0005). The program is
 * always an absolute path, never looked up on `PATH`, and no shell reads its arguments.
 */

/** The program by its absolute path, then its arguments. */
export type InstallerCommand = readonly [string, ...string[]];

export interface InstallerOptions {
  /** True gives the installer this terminal, for its output and `sudo`'s password prompt. */
  readonly terminal: boolean;
  readonly env: Readonly<Record<string, string | undefined>>;
}

/** All an installer is given of the environment: enough to find the user, the display and temp. */
const PASSED = [
  "PATH",
  "HOME",
  "USER",
  "LOGNAME",
  "LANG",
  "TERM",
  "TMPDIR",
  "DISPLAY",
  "WAYLAND_DISPLAY",
  "XAUTHORITY",
  "XDG_RUNTIME_DIR",
  "DBUS_SESSION_BUS_ADDRESS",
  "SystemRoot",
  "SystemDrive",
  "windir",
  "TEMP",
  "TMP",
  "USERPROFILE",
  "USERNAME",
  "APPDATA",
  "LOCALAPPDATA",
  "ProgramData",
  "ProgramFiles",
] as const;

const NOT_STARTED = aaError("INTERNAL_UPDATE_FAILED", "The installer could not be started");
const NOT_INSTALLED = aaError(
  "INTERNAL_UPDATE_FAILED",
  "The installer did not finish and may have replaced some files; check with aa --version, then update again",
);

/** The variables of `env` an installer is given; API keys and the like never are. */
export const installerEnv = (env: InstallerOptions["env"]): Record<string, string> =>
  Object.fromEntries(
    PASSED.flatMap((name) => {
      const value = env[name];
      return value === undefined ? [] : [[name, value]];
    }),
  );

function start(command: InstallerCommand, { terminal, env }: InstallerOptions, detached: boolean) {
  const io = terminal ? "inherit" : "ignore";
  try {
    return Bun.spawn([...command], {
      env: installerEnv(env),
      stdin: io,
      // Never this process's stdout: `--json` and the desktop channel write only their own there.
      stdout: terminal ? 2 : "ignore",
      stderr: io,
      detached,
    });
  } catch {
    return undefined;
  }
}

/** How long a package manager may take to answer a question about one file. */
const QUERY_MS = 10_000;

/** What a package manager prints when asked something, or undefined when it fails or is not there. */
export function queryPackages(
  command: InstallerCommand,
  env: InstallerOptions["env"],
): string | undefined {
  try {
    const asked = Bun.spawnSync([...command], {
      env: installerEnv(env),
      stdin: "ignore",
      stderr: "ignore",
      timeout: QUERY_MS,
    });
    return asked.success ? asked.stdout.toString() : undefined;
  } catch {
    return undefined;
  }
}

/** Runs the installer to its end; any exit code but 0 is a failure. */
export async function runInstaller(
  command: InstallerCommand,
  options: InstallerOptions,
): Promise<Result<void>> {
  const child = start(command, options, false);
  if (child === undefined) return err(NOT_STARTED);
  return (await child.exited) === 0 ? ok(undefined) : err(NOT_INSTALLED);
}

/** Starts an installer that goes on after `aa` ends, as Windows needs to replace `aa.exe`. */
export function startInstaller(command: InstallerCommand, options: InstallerOptions): Result<void> {
  const child = start(command, options, true);
  if (child === undefined) return err(NOT_STARTED);
  child.unref();
  return ok(undefined);
}

import { win32 } from "node:path";
import {
  aaError,
  desktopPackageFile,
  err,
  type InstallerFormat,
  installerFile,
  ok,
  type Result,
} from "@aa/core";
import type { InstallerCommand } from "@aa/sandbox";
import type { Env } from "#src/data-root.ts";
import type { Installed } from "#src/update/installed.ts";

/** Who asks for the administrator password: `sudo` in this terminal, or the system's own dialog. */
export type Asks = "terminal" | "dialog";

export interface CommandInput {
  readonly installed: Installed;
  /** The verified files, in the order `updateFiles` names them. */
  readonly files: readonly string[];
  /** macOS: the choices file that keeps the desktop app. */
  readonly choices: string;
  readonly asks: Asks;
  /** True when this process already runs as root. */
  readonly root: boolean;
  readonly env: Env;
  readonly exists: (path: string) => boolean;
}

const SUDO = "/usr/bin/sudo";
const DOAS = "/usr/bin/doas";
const PKEXEC = "/usr/bin/pkexec";
const DNF = "/usr/bin/dnf";

const NO_ELEVATION = aaError(
  "USER_INVALID_ARGUMENT",
  "Updating this install needs administrator rights; run aa update as root",
);

/** The release files that update `installed`: its installer, and its desktop package if it has one. */
export function updateFiles(installed: Installed, version: string): string[] {
  const { format, target, desktop } = installed;
  const packaged = format === "deb" || format === "rpm";
  return [
    installerFile(version, target, format),
    ...(desktop && packaged ? [desktopPackageFile(version, target, format)] : []),
  ];
}

/**
 * AppleScript that runs its arguments as an administrator, after macOS's own password dialog.
 * Each argument is quoted by AppleScript itself, so no path is ever read as script or shell.
 */
const AS_ADMINISTRATOR = [
  "on run argv",
  'set commandLine to ""',
  "repeat with part in argv",
  'set commandLine to commandLine & quoted form of (part as text) & " "',
  "end repeat",
  "do shell script commandLine with administrator privileges",
  "end run",
].flatMap((line) => ["-e", line]);

/** Each installer's own silent install, as docs/install.md gives it for managed installs. */
const INSTALL: Readonly<
  Record<InstallerFormat, (input: CommandInput, file: string) => InstallerCommand>
> = {
  msi: ({ installed, env }, file) => [
    win32.join(env.SystemRoot ?? "C:\\Windows", "System32", "msiexec.exe"),
    "/i",
    file,
    "/passive",
    "/norestart",
    ...(installed.system ? ["ALLUSERS=1"] : []),
    ...(installed.desktop ? ["INSTALLDESKTOP=1"] : []),
  ],
  pkg: ({ installed, choices }, file) => [
    "/usr/sbin/installer",
    "-pkg",
    file,
    ...(installed.desktop ? ["-applyChoiceChangesXML", choices] : []),
    "-target",
    "/",
  ],
  deb: ({ files }) => ["/usr/bin/apt-get", "install", "-y", ...files],
  rpm: ({ files, exists }) =>
    exists(DNF) ? [DNF, "install", "-y", ...files] : ["/usr/bin/rpm", "-U", ...files],
  apk: (_input, file) => ["/sbin/apk", "add", "--allow-untrusted", file],
  sh: ({ installed }, file) => [
    "/bin/sh",
    file,
    "--non-interactive",
    ...(installed.system ? ["--system"] : []),
    ...(installed.desktop ? ["--desktop"] : []),
  ],
};

/** The command that installs the verified files, asking for administrator rights where needed. */
export function installCommand(input: CommandInput): Result<InstallerCommand> {
  const { installed, files, asks, root, exists } = input;
  const command = INSTALL[installed.format](input, files[0] ?? "");
  // Windows Installer asks for its own rights (UAC).
  if (installed.format === "msi" || !installed.system || root) return ok(command);
  if (asks === "dialog") {
    if (installed.format === "pkg")
      return ok(["/usr/bin/osascript", ...AS_ADMINISTRATOR, ...command]);
    return exists(PKEXEC) ? ok([PKEXEC, ...command]) : err(NO_ELEVATION);
  }
  const elevate = [SUDO, DOAS].find(exists);
  return elevate === undefined ? err(NO_ELEVATION) : ok([elevate, ...command]);
}

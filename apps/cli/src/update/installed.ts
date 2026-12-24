import { posix, win32 } from "node:path";
import {
  DESKTOP_DIR,
  DESKTOP_NAME,
  type InstallerFormat,
  LINUX_PACKAGE,
  LINUX_SYSTEM,
  LINUX_USER,
  MACOS,
  MACOS_APP,
  PRODUCT_NAME,
  WINDOWS_APP,
  WINDOWS_FOLDER,
} from "@aa/core";
import type { InstallerCommand } from "@aa/sandbox";
import type { Env } from "#src/data-root.ts";

/** How this copy of `aa` was installed, which decides the installer that updates it. */
export interface Installed {
  readonly format: InstallerFormat;
  /** The release target, such as `bun-linux-x64-musl`: the name of the binary's own folder. */
  readonly target: string;
  /** True when it is installed for every user, so replacing it needs administrator rights. */
  readonly system: boolean;
  /** True when the desktop app is installed too, so the update keeps it. */
  readonly desktop: boolean;
}

export interface InstalledInput {
  /** The running executable, with links resolved. */
  readonly execPath: string;
  readonly platform: NodeJS.Platform;
  readonly env: Env;
  /** The home folder, with links resolved. */
  readonly home: string;
  readonly exists: (path: string) => boolean;
  /** A file's text, or undefined when it cannot be read. */
  readonly readText: (path: string) => string | undefined;
  /** What a package manager prints, or undefined when it fails or is not there. */
  readonly query: (command: InstallerCommand) => string | undefined;
}

type Place = Omit<Installed, "target">;

/**
 * `dpkg`'s record of the package, and `apk`'s database (its older and newer places). `rpm` keeps
 * its own in a binary database, so it is asked.
 */
const DPKG_RECORD = `/var/lib/dpkg/info/${PRODUCT_NAME}.list`;
const APK_DATABASES = ["/lib/apk/db/installed", "/usr/lib/apk/db/installed"];
const RPM = "/usr/bin/rpm";

function windowsPlace(root: string, input: InstalledInput): Place | null {
  const same = (parent: string | undefined) =>
    parent !== undefined && win32.join(parent, WINDOWS_FOLDER).toLowerCase() === root.toLowerCase();
  const { LOCALAPPDATA, ProgramFiles } = input.env;
  const user = LOCALAPPDATA === undefined ? undefined : win32.join(LOCALAPPDATA, "Programs");
  if (!same(user) && !same(ProgramFiles)) return null;
  const desktop = input.exists(win32.join(root, DESKTOP_DIR, WINDOWS_APP));
  return { format: "msi", system: !same(user), desktop };
}

/** Which package manager owns `/opt/assessor-agent`; an archive unpacked there has none. */
function packageFormat({
  execPath,
  exists,
  readText,
  query,
}: InstalledInput): InstallerFormat | null {
  if (exists(DPKG_RECORD)) return "deb";
  const owned = `P:${PRODUCT_NAME}`;
  const inApk = (path: string) => readText(path)?.split("\n").includes(owned) === true;
  if (APK_DATABASES.some(inApk)) return "apk";
  if (!exists(RPM)) return null;
  const owner = query([RPM, "-qf", "--queryformat", "%{NAME}", execPath]);
  return owner === PRODUCT_NAME ? "rpm" : null;
}

function linuxPlace(root: string, input: InstalledInput): Place | null {
  const desktop = input.exists(posix.join(root, DESKTOP_DIR, DESKTOP_NAME));
  if (root === LINUX_PACKAGE.root) {
    const format = packageFormat(input);
    return format === null ? null : { format, system: true, desktop };
  }
  if (root === LINUX_SYSTEM.root) return { format: "sh", system: true, desktop };
  if (root === LINUX_USER.root.replace("$HOME", input.home)) {
    return { format: "sh", system: false, desktop };
  }
  return null;
}

function placeOf(root: string, input: InstalledInput): Place | null {
  if (input.platform === "win32") return windowsPlace(root, input);
  if (input.platform === "linux") return linuxPlace(root, input);
  if (input.platform !== "darwin" || root !== MACOS.root) return null;
  return { format: "pkg", system: true, desktop: input.exists(`/Applications/${MACOS_APP}`) };
}

/**
 * How the running binary was installed, from where it is (`<root>/<target>/aa`, decision 0009).
 * Null for anything no installer placed: an unpacked archive, or `aa` run from source.
 */
export function installedAs(input: InstalledInput): Installed | null {
  const path = input.platform === "win32" ? win32 : posix;
  const folder = path.dirname(input.execPath);
  const target = path.basename(folder);
  if (!target.startsWith("bun-")) return null;
  const place = placeOf(path.dirname(folder), input);
  return place === null ? null : { ...place, target };
}

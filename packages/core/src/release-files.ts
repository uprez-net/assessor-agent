import { z } from "zod";

/**
 * What a release is called and where its installers put it (decision 0009): the one definition
 * the release tool builds from and `aa update` (decision 0014) finds its own installer with.
 */

/** The product name in file names and release metadata. */
export const PRODUCT_NAME = "assessor-agent";
/** The product as people see it: Start menu, Apps & features, the macOS installer. */
export const DISPLAY_NAME = "Assessor Agent";
export const HOMEPAGE = "https://github.com/uprez-net/assessor-agent";
/** The reverse-DNS id of the macOS package and the receipt `pkgutil --forget` removes. */
export const MACOS_PACKAGE_ID = "net.uprez.assessor-agent";

/** The kinds of installer a release ships; `sh` is the self-extracting `install.sh`. */
export const InstallerFormat = z.enum(["msi", "pkg", "deb", "rpm", "apk", "sh"]);
export type InstallerFormat = z.infer<typeof InstallerFormat>;

/** `bun-linux-x64-musl` becomes `linux-x64-musl`: the platform part of every release file name. */
export const platformOf = (target: string): string => target.slice("bun-".length);

/** The release file name of one installer, such as `assessor-agent-0.2.1-linux-x64-install.sh`. */
export const installerFile = (version: string, target: string, format: InstallerFormat): string =>
  format === "sh"
    ? `${PRODUCT_NAME}-${version}-${platformOf(target)}-install.sh`
    : `${PRODUCT_NAME}-${version}-${platformOf(target)}.${format}`;

/** Where the program files go, and the `aa` link put on `PATH` where the OS uses one. */
export interface InstallPlace {
  readonly root: string;
  readonly link: string;
}

/** `.deb`, `.rpm` and `.apk`: the package manager owns both paths. */
export const LINUX_PACKAGE: InstallPlace = { root: "/opt/assessor-agent", link: "/usr/bin/aa" };
/** `install.sh` with no root: nothing outside the home folder. */
export const LINUX_USER: InstallPlace = {
  root: "$HOME/.local/lib/assessor-agent",
  link: "$HOME/.local/bin/aa",
};
/** `install.sh --system`: kept apart from the packages' paths, so the two never collide. */
export const LINUX_SYSTEM: InstallPlace = {
  root: "/usr/local/lib/assessor-agent",
  link: "/usr/local/bin/aa",
};
export const MACOS: InstallPlace = { root: "/usr/local/assessor-agent", link: "/usr/local/bin/aa" };
/** The folder name under `%LOCALAPPDATA%\Programs` (per user) or `%ProgramFiles%` (per machine). */
export const WINDOWS_FOLDER = DISPLAY_NAME;

/** The folder, inside the install root and inside a staged payload, that holds the desktop app. */
export const DESKTOP_DIR = "desktop";
/** The Linux package and the Linux program's file name. */
export const DESKTOP_NAME = `${PRODUCT_NAME}-desktop`;
/** The Windows program's file name. */
export const WINDOWS_APP = `${DISPLAY_NAME}.exe`;
/** The macOS bundle's folder name in /Applications. */
export const MACOS_APP = `${DISPLAY_NAME}.app`;
export const MACOS_APP_ID = `${MACOS_PACKAGE_ID}.desktop`;

/** The Linux desktop package's file name, such as `assessor-agent-desktop-0.3.0-linux-x64.deb`. */
export const desktopPackageFile = (
  version: string,
  target: string,
  format: "deb" | "rpm",
): string => `${DESKTOP_NAME}-${version}-${platformOf(target)}.${format}`;

/**
 * The choices file that has a silent `.pkg` install include the desktop app, which is off by
 * default (`installer -applyChoiceChangesXML`).
 */
export const DESKTOP_CHOICES_XML = `<?xml version="1.0" encoding="UTF-8"?>
<!DOCTYPE plist PUBLIC "-//Apple//DTD PLIST 1.0//EN" "http://www.apple.com/DTDs/PropertyList-1.0.dtd">
<plist version="1.0">
<array>
  <dict>
    <key>attributeSetting</key>
    <integer>1</integer>
    <key>choiceAttribute</key>
    <string>selected</string>
    <key>choiceIdentifier</key>
    <string>${MACOS_APP_ID}</string>
  </dict>
</array>
</plist>
`;

/** The signed note on a release's checksums (`minisign -t`): the product, the version, the commit. */
export const signedReleaseOf = (trustedComment: string): string | undefined =>
  new RegExp(`^${PRODUCT_NAME} (\\S+) [0-9a-f]{40}$`).exec(trustedComment)?.[1];

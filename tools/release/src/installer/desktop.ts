import { posix } from "node:path";
import type { Target } from "@aa/tools-build/targets";
import { epochToIso } from "#src/epoch.ts";
import {
  DISPLAY_NAME,
  HOMEPAGE,
  LINUX_PACKAGE,
  MACOS_PACKAGE_ID,
  PUBLISHER,
  platformOf,
  SUMMARY,
  UNSIGNED_NOTE,
} from "#src/installer/layout.ts";
import { PRODUCT_NAME } from "#src/version.ts";

/**
 * The desktop app's part of every installer (P14-T16, decision 0010). There are no separate
 * desktop installers: each one offers the app as an option, off by default, and the app runs the
 * `aa` the installer already places (one copy of the engine). The app goes in `desktop/` inside
 * the CLI's install folder, where it finds `aa` one folder up; on macOS it is an app bundle in
 * /Applications.
 */

/**
 * The targets the app is built for. musl is left out: Tauri's WebKitGTK webview has no musl
 * build to run on (decision 0010, the spike), so Alpine installers do not ask. Linux arm64 and
 * Windows arm64 wait for native runners to build them on.
 */
export const DESKTOP_TARGETS: readonly Target[] = [
  "bun-linux-x64",
  "bun-darwin-arm64",
  "bun-darwin-x64",
  "bun-windows-x64",
];

export const hasDesktop = (target: Target): boolean => DESKTOP_TARGETS.includes(target);

/** The folder, inside the install root and inside a staged payload, that holds the app. */
export const DESKTOP_DIR = "desktop";
/** The Linux package and the Linux and Windows program's file name. */
export const DESKTOP_NAME = `${PRODUCT_NAME}-desktop`;
/** The macOS bundle's folder name in /Applications. */
export const MACOS_APP = `${DISPLAY_NAME}.app`;
export const MACOS_APP_ID = `${MACOS_PACKAGE_ID}.desktop`;
/** The desktop component package inside the `.pkg`. */
export const DESKTOP_COMPONENT_PKG = "assessor-agent-desktop.pkg";

/** The app's program in a staged desktop folder, per platform. */
export function desktopProgram(target: Target): string {
  if (target.startsWith("bun-windows-")) return `${DISPLAY_NAME}.exe`;
  if (target.startsWith("bun-darwin-")) return `${MACOS_APP}/Contents/MacOS/${DESKTOP_NAME}`;
  return DESKTOP_NAME;
}

/** Linux: the icon file beside the program, for the menu entry. */
export const LINUX_ICON = `${PRODUCT_NAME}.png`;

/** The freedesktop menu entry that opens the app; `exec` and `icon` are absolute paths. */
export const desktopEntry = (exec: string, icon: string): string =>
  [
    "[Desktop Entry]",
    "Type=Application",
    `Name=${DISPLAY_NAME}`,
    `Comment=${SUMMARY}`,
    `Exec="${exec}"`,
    `Icon=${icon}`,
    "Terminal=false",
    "Categories=Office;Security;",
    "StartupNotify=true",
    "",
  ].join("\n");

/** The macOS bundle's Info.plist. */
export const infoPlist = (version: string): string =>
  [
    '<?xml version="1.0" encoding="UTF-8"?>',
    '<!DOCTYPE plist PUBLIC "-//Apple//DTD PLIST 1.0//EN" "http://www.apple.com/DTDs/PropertyList-1.0.dtd">',
    '<plist version="1.0">',
    "<dict>",
    "  <key>CFBundleName</key>",
    `  <string>${DISPLAY_NAME}</string>`,
    "  <key>CFBundleDisplayName</key>",
    `  <string>${DISPLAY_NAME}</string>`,
    "  <key>CFBundleIdentifier</key>",
    `  <string>${MACOS_APP_ID}</string>`,
    "  <key>CFBundleExecutable</key>",
    `  <string>${DESKTOP_NAME}</string>`,
    "  <key>CFBundleIconFile</key>",
    "  <string>icon.icns</string>",
    "  <key>CFBundlePackageType</key>",
    "  <string>APPL</string>",
    "  <key>CFBundleShortVersionString</key>",
    `  <string>${version}</string>`,
    "  <key>CFBundleVersion</key>",
    `  <string>${version}</string>`,
    "  <key>LSMinimumSystemVersion</key>",
    "  <string>11.0</string>",
    "  <key>NSHighResolutionCapable</key>",
    "  <true/>",
    "</dict>",
    "</plist>",
    "",
  ].join("\n");

/** The Linux desktop package's file name, such as `assessor-agent-desktop-0.3.0-linux-x64.deb`. */
export const desktopPackageFile = (
  version: string,
  target: Target,
  format: "deb" | "rpm",
): string => `${DESKTOP_NAME}-${version}-${platformOf(target)}.${format}`;

/** The webview each Linux package needs (P6 relaxed for the app only, Amendment A4). */
const WEBKIT: Readonly<Record<"deb" | "rpm", string>> = {
  deb: "libwebkit2gtk-4.1-0",
  rpm: "webkit2gtk4.1",
};

export interface DesktopPackageInput {
  readonly version: string;
  readonly target: Target;
  readonly epoch: number;
  readonly format: "deb" | "rpm";
  /** The staged desktop folder, as nfpm reads it. */
  readonly stage: string;
  /** The files in it, relative to `stage`. */
  readonly files: readonly string[];
  /** The menu entry's path, as nfpm reads it. */
  readonly entry: string;
}

/**
 * The nfpm definition of `assessor-agent-desktop`: the app in `/opt/assessor-agent/desktop`, its
 * menu entry and icon, depending on the same version of the CLI package and on WebKitGTK.
 */
export function nfpmDesktopConfig(input: DesktopPackageInput) {
  const root = posix.join(LINUX_PACKAGE.root, DESKTOP_DIR);
  const owned = { owner: "root", group: "root" };
  return {
    name: DESKTOP_NAME,
    arch: input.target.includes("-arm64") ? "arm64" : "amd64",
    platform: "linux",
    version: input.version,
    release: "1",
    section: "utils",
    priority: "optional",
    maintainer: PUBLISHER,
    vendor: PUBLISHER,
    homepage: HOMEPAGE,
    description: `${DISPLAY_NAME} desktop app, over the aa it depends on. ${UNSIGNED_NOTE}`,
    mtime: epochToIso(input.epoch),
    depends: [
      input.format === "deb"
        ? `${PRODUCT_NAME} (= ${input.version}-1)`
        : `${PRODUCT_NAME} = ${input.version}-1`,
      WEBKIT[input.format],
    ],
    contents: [
      { dst: root, type: "dir", file_info: { mode: 0o755, ...owned } },
      ...input.files.map((path) => ({
        src: posix.join(input.stage, path),
        dst: posix.join(root, path),
        type: "file",
        file_info: { mode: path === DESKTOP_NAME ? 0o755 : 0o644, ...owned },
      })),
      {
        src: input.entry,
        dst: `/usr/share/applications/${PRODUCT_NAME}.desktop`,
        type: "file",
        file_info: { mode: 0o644, ...owned },
      },
    ],
  };
}

/** The `.pkg`'s choice for the app: shown on Customise, off unless chosen (or a choices XML). */
export const desktopChoiceLines = (version: string): string[] => [
  `  <choice id="${MACOS_APP_ID}" visible="true" start_selected="false" title="Desktop app" description="${DISPLAY_NAME}.app in /Applications, over the same aa. Needs nothing else.">`,
  `    <pkg-ref id="${MACOS_APP_ID}" />`,
  "  </choice>",
  `  <pkg-ref id="${MACOS_APP_ID}" version="${version}" onConclusion="none">${DESKTOP_COMPONENT_PKG}</pkg-ref>`,
];

/** The `.pkg` desktop component's bundle settings: install where it says, upgrade in place. */
export const desktopComponentPlist = (): string =>
  [
    '<?xml version="1.0" encoding="UTF-8"?>',
    '<!DOCTYPE plist PUBLIC "-//Apple//DTD PLIST 1.0//EN" "http://www.apple.com/DTDs/PropertyList-1.0.dtd">',
    '<plist version="1.0">',
    "<array>",
    "  <dict>",
    "    <key>RootRelativeBundlePath</key>",
    `    <string>${MACOS_APP}</string>`,
    "    <key>BundleIsRelocatable</key>",
    "    <false/>",
    "    <key>BundleIsVersionChecked</key>",
    "    <false/>",
    "    <key>BundleOverwriteAction</key>",
    "    <string>upgrade</string>",
    "    <key>BundleHasStrictIdentifier</key>",
    "    <true/>",
    "  </dict>",
    "</array>",
    "</plist>",
    "",
  ].join("\n");

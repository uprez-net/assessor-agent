import type { Target } from "@aa/tools-build/targets";
import {
  binaryInRoot,
  DISPLAY_NAME,
  MACOS,
  MACOS_PACKAGE_ID,
  platformOf,
  UNSIGNED_NOTE,
} from "#src/installer/layout.ts";

/** What the `.pkg` is made from. */
export interface PkgInput {
  readonly version: string;
  readonly target: Target;
}

/** The component package `pkgbuild` writes and the distribution names. */
export const COMPONENT_PKG = "component.pkg";
/** Files the installer adds to the install root beside the bundle's tree. */
export const SETUP_COMMAND = "setup.command";
export const UNINSTALL_SCRIPT = "uninstall.sh";
export const CONCLUSION_HTML = "conclusion.html";

const hostArch = (target: Target): string => (target === "bun-darwin-arm64" ? "arm64" : "x86_64");

/**
 * The distribution `productbuild` reads (decision 0009): one hidden choice, the system volume
 * only, no customisation, and a last page that says how setup starts.
 */
export function distributionXml(input: PkgInput): string {
  return [
    '<?xml version="1.0" encoding="utf-8"?>',
    '<installer-gui-script minSpecVersion="2">',
    `  <title>${DISPLAY_NAME} ${input.version}</title>`,
    `  <options customize="never" require-scripts="true" rootVolumeOnly="true" hostArchitectures="${hostArch(input.target)}" />`,
    '  <domains enable_anywhere="false" enable_currentUserHome="false" enable_localSystem="true" />',
    `  <conclusion file="${CONCLUSION_HTML}" mime-type="text/html" />`,
    "  <choices-outline>",
    `    <line choice="${MACOS_PACKAGE_ID}" />`,
    "  </choices-outline>",
    `  <choice id="${MACOS_PACKAGE_ID}" visible="false" title="${DISPLAY_NAME}">`,
    `    <pkg-ref id="${MACOS_PACKAGE_ID}" />`,
    "  </choice>",
    `  <pkg-ref id="${MACOS_PACKAGE_ID}" version="${input.version}" onConclusion="none">${COMPONENT_PKG}</pkg-ref>`,
    "</installer-gui-script>",
    "",
  ].join("\n");
}

/**
 * The post-install script. It runs as root with no terminal, so it never runs setup itself: it
 * links `aa` onto PATH and, in the Installer app only (not `installer -pkg`, which sets
 * COMMAND_LINE_INSTALL), opens Terminal running `aa setup` as the user at the console.
 */
export function postinstall(input: PkgInput): string {
  return [
    "#!/bin/sh",
    "set -eu",
    `root=${MACOS.root}`,
    `link=${MACOS.link}`,
    'mkdir -p "$(dirname "$link")"',
    `ln -sf "$root/${binaryInRoot(input.target)}" "$link"`,
    // biome-ignore lint/suspicious/noTemplateCurlyInString: shell parameter expansion, not a template
    'if [ -z "${COMMAND_LINE_INSTALL:-}" ]; then',
    "  user=$(stat -f %Su /dev/console || true)",
    '  if [ -n "$user" ] && [ "$user" != root ]; then',
    `    launchctl asuser "$(id -u "$user")" sudo -u "$user" open -a Terminal "$root/${SETUP_COMMAND}" || true`,
    "  fi",
    "fi",
    "exit 0",
    "",
  ].join("\n");
}

/** What Terminal runs when the installer opens it: setup, then a shell prompt stays. */
export const setupCommand = (): string =>
  // biome-ignore lint/suspicious/noTemplateCurlyInString: shell parameter expansion, not a template
  ["#!/bin/sh", `"${MACOS.link}" setup`, 'exec "${SHELL:-/bin/zsh}" -l', ""].join("\n");

/**
 * The uninstall command (`sudo /usr/local/assessor-agent/uninstall.sh`): removes the link if it is
 * this install's, the program files and the package receipt. Settings and engagements stay.
 */
export function uninstallScript(): string {
  return [
    "#!/bin/sh",
    "set -eu",
    'if [ "$(id -u)" != 0 ]; then',
    `  echo "Run it with sudo: sudo ${MACOS.root}/${UNINSTALL_SCRIPT}" >&2`,
    "  exit 1",
    "fi",
    `root=${MACOS.root}`,
    `link=${MACOS.link}`,
    'if [ -L "$link" ]; then',
    '  case "$(readlink "$link")" in "$root"/*) rm -f "$link" ;; esac',
    "fi",
    'rm -rf "$root"',
    `pkgutil --forget ${MACOS_PACKAGE_ID} > /dev/null 2>&1 || true`,
    `echo "Removed ${DISPLAY_NAME}. Your settings and engagements are kept."`,
    "",
  ].join("\n");
}

/** The installer's last page. */
export function conclusionHtml(input: PkgInput): string {
  return [
    '<!DOCTYPE html><html><head><meta charset="utf-8"></head><body style="font-family: -apple-system, sans-serif">',
    `<h2>${DISPLAY_NAME} ${input.version} is installed</h2>`,
    `<p>Terminal opens with <code>aa setup</code>, which checks the model server, the keychain and the installation. If it does not open, open Terminal and run <code>aa setup</code>.</p>`,
    `<p>To uninstall: <code>sudo ${MACOS.root}/${UNINSTALL_SCRIPT}</code>. Your settings and engagements are kept.</p>`,
    `<p>${UNSIGNED_NOTE}</p>`,
    `<p>${platformOf(input.target)}</p>`,
    "</body></html>",
    "",
  ].join("\n");
}

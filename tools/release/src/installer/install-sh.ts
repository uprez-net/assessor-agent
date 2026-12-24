import {
  DESKTOP_DIR,
  DESKTOP_NAME,
  DISPLAY_NAME,
  LINUX_SYSTEM,
  LINUX_USER,
  platformOf,
} from "@aa/core";
import type { Target } from "@aa/tools-build/targets";
import { desktopEntry, LINUX_ICON } from "#src/installer/desktop.ts";
import { binaryInRoot, UNSIGNED_NOTE } from "#src/installer/layout.ts";

/** What the self-extracting script is made from: the release, the target and its payload. */
export interface InstallShInput {
  readonly version: string;
  readonly target: Target;
  /** SHA-256 of the `.tar.gz` payload appended after the script, as lower-case hex. */
  readonly payloadSha256: string;
  /** True when the payload carries the desktop app in `desktop/` (P14-T16). */
  readonly desktop?: boolean;
}

/** The desktop app's lines: asked (default no) or `--desktop`, its menu entry, its WebKitGTK check. */
function desktopLines(): string[] {
  const program = `$root/${DESKTOP_DIR}/${DESKTOP_NAME}`;
  const entry = desktopEntry(program, `$root/${DESKTOP_DIR}/${LINUX_ICON}`);
  return [
    'if [ "$desktop" = 0 ] && [ "$interactive" = 1 ] && [ -t 0 ] && [ -t 1 ]; then',
    '  printf "Install the desktop app too? [y/N] "',
    "  read -r answer || answer=",
    '  case "$answer" in [yY]*) desktop=1 ;; esac',
    "fi",
    'if [ "$desktop" = 1 ]; then',
    '  mkdir -p "$apps"',
    '  cat > "$apps/assessor-agent.desktop" <<DESKTOP_ENTRY',
    ...entry.trimEnd().split("\n"),
    "DESKTOP_ENTRY",
    `  echo "Installed the desktop app; it is in your applications menu as ${DISPLAY_NAME}."`,
    "  if ! (ldconfig -p 2> /dev/null | grep -q libwebkit2gtk-4.1); then",
    '    echo "note: the desktop app needs WebKitGTK 4.1: sudo apt install libwebkit2gtk-4.1-0, or sudo dnf install webkit2gtk4.1" >&2',
    "  fi",
    "else",
    `  rm -rf "$root/${DESKTOP_DIR}" "$apps/assessor-agent.desktop"`,
    "fi",
    // biome-ignore lint/suspicious/noTemplateCurlyInString: shell parameter expansion, not a template
    'if [ "$desktop" = 1 ] && [ "$interactive" = 1 ] && [ -n "${DISPLAY:-}${WAYLAND_DISPLAY:-}" ]; then',
    "  trap - EXIT INT TERM",
    '  rm -rf "$work"',
    `  nohup "${program}" > /dev/null 2>&1 &`,
    '  echo "The desktop app opens on its first-run setup."',
    "  exit 0",
    "fi",
  ];
}

/** `$HOME/...` written for the shell, which expands it at run time. */
const shellPath = (path: string): string => path.replace("$HOME", '"$HOME"');

/**
 * The script part of `install.sh` (decision 0009): POSIX sh that runs on glibc distributions and
 * on Alpine's busybox. It checks its payload's SHA-256 before extracting anything and refuses a
 * mismatch, installs to `~/.local` with no root or under `/usr/local` with `--system`, replaces
 * only the program files on an upgrade, and never touches settings or engagements. It makes no
 * network call. At a terminal it ends in `aa setup`; `--non-interactive` stops before.
 */
function scriptLines(input: InstallShInput, payloadLine: number): string[] {
  const binary = binaryInRoot(input.target);
  return [
    "#!/bin/sh",
    `# ${DISPLAY_NAME} ${input.version} for ${platformOf(input.target)}: a self-extracting installer.`,
    "# It makes no network call. The payload after the last line is checked before it is used.",
    `# ${UNSIGNED_NOTE}`,
    "set -eu",
    `VERSION='${input.version}'`,
    `PAYLOAD_SHA256='${input.payloadSha256}'`,
    `PAYLOAD_LINE=${payloadLine}`,
    "usage() {",
    `  echo "usage: sh $0 [--system] [--non-interactive] [--uninstall]${input.desktop === true ? " [--desktop]" : ""}"`,
    `  echo "  installs ${DISPLAY_NAME} $VERSION to ~/.local (no root), or /usr/local with --system"`,
    "}",
    "system=0 interactive=1 action=install desktop=0",
    'for arg in "$@"; do',
    '  case "$arg" in',
    "    --system) system=1 ;;",
    "    --non-interactive) interactive=0 ;;",
    "    --uninstall) action=uninstall ;;",
    ...(input.desktop === true ? ["    --desktop) desktop=1 ;;"] : []),
    "    -h | --help) usage; exit 0 ;;",
    '    *) usage >&2; echo "unknown option: $arg" >&2; exit 2 ;;',
    "  esac",
    "done",
    'if [ "$system" = 1 ]; then',
    `  root=${LINUX_SYSTEM.root} link=${LINUX_SYSTEM.link} apps=/usr/local/share/applications`,
    "else",
    `  root=${shellPath(LINUX_USER.root)} link=${shellPath(LINUX_USER.link)} apps=${shellPath("$HOME/.local/share/applications")}`,
    "fi",
    'bindir=$(dirname "$link")',
    "remove_link() {",
    '  if [ -L "$link" ]; then',
    '    case "$(readlink "$link")" in "$root"/*) rm -f "$link" ;; esac',
    "  fi",
    "}",
    'if [ "$action" = uninstall ]; then',
    "  remove_link",
    '  rm -rf "$root"',
    '  rm -f "$apps/assessor-agent.desktop"',
    `  echo "Removed ${DISPLAY_NAME} from $root. Your settings and engagements are kept."`,
    "  exit 0",
    "fi",
    "if command -v sha256sum > /dev/null 2>&1; then",
    "  digest() { sha256sum \"$1\" | cut -d ' ' -f 1; }",
    "elif command -v shasum > /dev/null 2>&1; then",
    "  digest() { shasum -a 256 \"$1\" | cut -d ' ' -f 1; }",
    "else",
    '  echo "refused: no sha256sum or shasum to check the payload with" >&2',
    "  exit 1",
    "fi",
    // biome-ignore lint/suspicious/noTemplateCurlyInString: shell parameter expansion, not a template
    'work=$(mktemp -d "${TMPDIR:-/tmp}/aa-install.XXXXXX")',
    "trap 'rm -rf \"$work\"' EXIT INT TERM",
    'tail -n "+$PAYLOAD_LINE" "$0" > "$work/payload.tar.gz"',
    'if [ "$(digest "$work/payload.tar.gz")" != "$PAYLOAD_SHA256" ]; then',
    '  echo "refused: the payload does not match its SHA-256; download the installer again" >&2',
    "  exit 1",
    "fi",
    'mkdir -p "$(dirname "$root")" "$bindir"',
    'new="$root.new.$$"',
    'rm -rf "$new"',
    'mkdir -p "$new"',
    'tar -xzf "$work/payload.tar.gz" -C "$new"',
    'rm -rf "$root"',
    'mv "$new" "$root"',
    `ln -sf "$root/${binary}" "$link"`,
    `echo "Installed ${DISPLAY_NAME} $VERSION in $root; aa is $link"`,
    // biome-ignore lint/suspicious/noTemplateCurlyInString: shell parameter expansion, not a template
    'case ":${PATH:-}:" in',
    '  *":$bindir:"*) ;;',
    '  *) echo "warning: $bindir is not on PATH; add it, for example: export PATH=\\"$bindir:\\$PATH\\"" >&2 ;;',
    "esac",
    ...(input.desktop === true ? desktopLines() : []),
    'if [ "$interactive" = 1 ] && [ -t 0 ] && [ -t 1 ]; then',
    "  trap - EXIT INT TERM",
    '  rm -rf "$work"',
    '  exec "$link" setup',
    "fi",
    'echo "Run aa setup to finish."',
    "exit 0",
  ];
}

/**
 * The text of the script, ending in a newline; the gzip payload follows it byte for byte, from
 * the line after the script's last line, which the script itself names.
 */
export function installShHeader(input: InstallShInput): string {
  const lines = scriptLines(input, scriptLines(input, 0).length + 1);
  return `${lines.join("\n")}\n`;
}

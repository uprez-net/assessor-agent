import { posix } from "node:path";
import type { Target } from "@aa/tools-build/targets";
import { epochToIso } from "#src/epoch.ts";
import {
  binaryInRoot,
  DISPLAY_NAME,
  foldersOf,
  HOMEPAGE,
  isMusl,
  LINUX_PACKAGE,
  modeOf,
  PUBLISHER,
  SUMMARY,
  UNSIGNED_NOTE,
} from "#src/installer/layout.ts";
import { PRODUCT_NAME } from "#src/version.ts";

/** The Linux package formats nfpm builds from the one configuration below. */
export type LinuxPackageFormat = "deb" | "rpm" | "apk";

/** What a Linux package is made from. */
export interface LinuxPackageInput {
  readonly version: string;
  readonly target: Target;
  /** SOURCE_DATE_EPOCH: every file time in the package. */
  readonly epoch: number;
  /** The folder holding the payload, as nfpm reads it. */
  readonly stage: string;
  /** The payload's files, relative to `stage`. */
  readonly files: readonly string[];
  /** The post-install script's path, as nfpm reads it. */
  readonly postinstall: string;
}

/** nfpm takes Go's architecture names and spells them per format (amd64, x86_64, aarch64). */
const nfpmArch = (target: Target): "amd64" | "arm64" =>
  target.includes("-arm64") ? "arm64" : "amd64";

/**
 * Alpine's musl build needs the C++ runtime (INSTALL.md, Alpine); `apk add` of the local file
 * takes it from the packages already installed, with no network.
 */
const MUSL_DEPENDS = ["libstdc++", "libgcc"];

/**
 * The nfpm configuration (decision 0009): one definition of the file list, install paths and
 * metadata for `.deb`, `.rpm` and `.apk`. Every folder is listed, so a remove leaves nothing of
 * the program behind; `/usr/bin/aa` links to the binary in the bundle's layout. Written as JSON,
 * which nfpm reads as YAML.
 */
export function nfpmConfig(input: LinuxPackageInput) {
  const { root, link } = LINUX_PACKAGE;
  const owned = { owner: "root", group: "root" };
  return {
    name: PRODUCT_NAME,
    arch: nfpmArch(input.target),
    platform: "linux",
    version: input.version,
    release: "1",
    section: "utils",
    priority: "optional",
    maintainer: PUBLISHER,
    vendor: PUBLISHER,
    homepage: HOMEPAGE,
    description: `${DISPLAY_NAME}: ${SUMMARY}. ${UNSIGNED_NOTE}`,
    mtime: epochToIso(input.epoch),
    contents: [
      { dst: root, type: "dir", file_info: { mode: 0o755, ...owned } },
      ...foldersOf(input.files).map((folder) => ({
        dst: posix.join(root, folder),
        type: "dir",
        file_info: { mode: 0o755, ...owned },
      })),
      ...input.files.map((path) => ({
        src: posix.join(input.stage, path),
        dst: posix.join(root, path),
        type: "file",
        file_info: { mode: modeOf(path, input.target), ...owned },
      })),
      { src: posix.join(root, binaryInRoot(input.target)), dst: link, type: "symlink" },
    ],
    scripts: { postinstall: input.postinstall },
    ...(isMusl(input.target) && { depends: MUSL_DEPENDS }),
  };
}

/** The package formats of a Linux target. */
export const linuxFormatsOf = (target: Target): readonly LinuxPackageFormat[] =>
  isMusl(target) ? ["apk"] : ["deb", "rpm"];

/**
 * The post-install script every Linux package runs: as root and with no terminal, so it never
 * starts setup itself; it says how to.
 */
export const POSTINSTALL = [
  "#!/bin/sh",
  `echo "${DISPLAY_NAME} is installed: aa is ${LINUX_PACKAGE.link}."`,
  'echo "Run aa setup as your own user (not root) to finish."',
  "exit 0",
  "",
].join("\n");

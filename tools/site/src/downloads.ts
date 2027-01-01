import { desktopPackageFile, type InstallerFormat, installerFile } from "@aa/core";
import type { Target } from "@aa/tools-build/targets";
import { type Mark, marksOf } from "#src/icons.ts";
import { fileOf, type ReleaseFile, type SiteRelease } from "#src/releases.ts";

/** The systems the download buttons tell apart, as `assets/site.js` names them. */
export type Os = "windows" | "macos" | "linux";

export interface Download {
  readonly label: string;
  readonly file: ReleaseFile;
  readonly marks: readonly Mark[];
  /** Set on the one file the page offers a visitor whose computer it fits. */
  readonly fits?: { readonly arch: "x64" | "arm64"; readonly says: string } | undefined;
}

export interface DownloadCard {
  readonly os: Os;
  readonly name: string;
  readonly mark: Mark;
  readonly guide: string;
  readonly note: string;
  readonly downloads: readonly Download[];
}

interface Wanted {
  readonly label: string;
  readonly target: Target;
  readonly format: InstallerFormat;
  readonly desktop?: boolean;
  readonly fits?: Download["fits"];
}

const CARDS: readonly (Omit<DownloadCard, "downloads"> & { readonly wanted: readonly Wanted[] })[] =
  [
    {
      os: "windows",
      name: "Windows",
      mark: "windows",
      guide: "docs/install-windows/",
      note: "Windows 10 and 11. The x64 installer can add the desktop app.",
      wanted: [
        {
          label: "Intel or AMD (x64)",
          target: "bun-windows-x64",
          format: "msi",
          fits: { arch: "x64", says: "Windows (x64)" },
        },
        {
          label: "ARM (arm64)",
          target: "bun-windows-arm64",
          format: "msi",
          fits: { arch: "arm64", says: "Windows (ARM)" },
        },
      ],
    },
    {
      os: "macos",
      name: "macOS",
      mark: "apple",
      guide: "docs/install-macos/",
      note: "Both can add the desktop app.",
      wanted: [
        {
          label: "Apple silicon (M1 or later)",
          target: "bun-darwin-arm64",
          format: "pkg",
          fits: { arch: "arm64", says: "macOS (Apple silicon)" },
        },
        {
          label: "Intel",
          target: "bun-darwin-x64",
          format: "pkg",
          fits: { arch: "x64", says: "macOS (Intel)" },
        },
      ],
    },
    {
      os: "linux",
      name: "Linux",
      mark: "linux",
      guide: "docs/install-linux/",
      note: "install.sh needs no root. The desktop app is for x64, and a package of its own beside the .deb or .rpm.",
      wanted: [
        {
          label: "Any distribution, x64",
          target: "bun-linux-x64",
          format: "sh",
          fits: { arch: "x64", says: "Linux (x64)" },
        },
        {
          label: "Any distribution, arm64",
          target: "bun-linux-arm64",
          format: "sh",
          fits: { arch: "arm64", says: "Linux (arm64)" },
        },
        { label: "Debian, Ubuntu, x64", target: "bun-linux-x64", format: "deb" },
        { label: "Debian, Ubuntu, arm64", target: "bun-linux-arm64", format: "deb" },
        { label: "Fedora, RHEL, x64", target: "bun-linux-x64", format: "rpm" },
        { label: "Fedora, RHEL, arm64", target: "bun-linux-arm64", format: "rpm" },
        { label: "Desktop app, .deb", target: "bun-linux-x64", format: "deb", desktop: true },
        { label: "Desktop app, .rpm", target: "bun-linux-x64", format: "rpm", desktop: true },
        { label: "Alpine, x64", target: "bun-linux-x64-musl", format: "apk" },
        { label: "Alpine, arm64", target: "bun-linux-arm64-musl", format: "apk" },
      ],
    },
  ];

const nameOf = (version: string, { target, format, desktop }: Wanted): string =>
  desktop === true && (format === "deb" || format === "rpm")
    ? desktopPackageFile(version, target, format)
    : installerFile(version, target, format);

/** What the download section offers of a release, with only the files it really has. */
export const downloadCards = (release: SiteRelease): DownloadCard[] =>
  CARDS.map(({ wanted, ...card }) => ({
    ...card,
    downloads: wanted.flatMap((want) => {
      const file = fileOf(release, nameOf(release.version, want));
      return file === undefined
        ? []
        : [{ label: want.label, file, marks: marksOf(want.target, want.format), fits: want.fits }];
    }),
  }));

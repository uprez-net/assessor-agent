import {
  compareVersions,
  desktopPackageFile,
  HOMEPAGE,
  type InstallerFormat,
  IsoInstant,
  installerFile,
  PRODUCT_NAME,
  ReleasedVersion,
} from "@aa/core";
import { TARGETS, type Target } from "@aa/tools-build/targets";
import { z } from "zod";
import { type Mark, marksOf } from "#src/icons.ts";
import { SiteError } from "#src/site.ts";

/** The fields used of a release as GitHub's API lists it; the rest is dropped. */
const GithubRelease = z.object({
  tag_name: z.string(),
  draft: z.boolean(),
  prerelease: z.boolean(),
  published_at: IsoInstant.nullish(),
  html_url: z.url(),
  body: z.string().nullish(),
  assets: z.array(
    z.object({
      name: z.string(),
      size: z.int().nonnegative(),
      state: z.string(),
      digest: z
        .string()
        .regex(/^sha256:[0-9a-f]{64}$/)
        .nullish(),
      browser_download_url: z.url().startsWith(`${HOMEPAGE}/releases/download/`),
    }),
  ),
});

/** `gh api --paginate --slurp` gives a list of pages; one page alone is a plain list. */
const GithubReleases = z.union([z.array(z.array(GithubRelease)), z.array(GithubRelease)]);

export interface ReleaseFile {
  readonly name: string;
  readonly size: number;
  readonly url: string;
  readonly sha256: string | undefined;
}

export interface SiteRelease {
  readonly version: ReleasedVersion;
  readonly tag: string;
  readonly date: string | undefined;
  readonly page: string;
  /** The release's notes, in Markdown. */
  readonly notes: string;
  readonly files: readonly ReleaseFile[];
}

/** The published releases in `gh api`'s answer, newest version first; drafts are left out. */
export function parseReleases(text: string): SiteRelease[] {
  let json: unknown;
  try {
    json = JSON.parse(text);
  } catch {
    throw new SiteError("the releases file is not JSON");
  }
  const parsed = GithubReleases.safeParse(json);
  if (!parsed.success) throw new SiteError(`the releases file: ${z.prettifyError(parsed.error)}`);
  return parsed.data
    .flat()
    .flatMap((listed): SiteRelease[] => {
      const version = ReleasedVersion.safeParse(listed.tag_name.replace(/^v/, ""));
      if (listed.draft || listed.prerelease || !version.success) return [];
      return [
        {
          version: version.data,
          tag: listed.tag_name,
          date: listed.published_at?.slice(0, 10),
          page: listed.html_url,
          notes: (listed.body ?? "").replaceAll("\r\n", "\n"),
          files: listed.assets
            .filter((asset) => asset.state === "uploaded")
            .map((asset) => ({
              name: asset.name,
              size: asset.size,
              url: asset.browser_download_url,
              sha256: asset.digest?.slice("sha256:".length),
            })),
        },
      ];
    })
    .sort((a, b) => compareVersions(b.version, a.version));
}

/** What a release file is for, in words, and the group it is listed in. */
export interface FileKind {
  readonly group: "Installers" | "Desktop app packages" | "Archives" | "Checks" | "Other files";
  readonly label: string;
  /** The marks of the systems it is for; none for a checksum. */
  readonly marks: readonly Mark[];
}

const PLATFORM_WORDS: Readonly<Record<Target, string>> = {
  "bun-windows-x64": "Windows, Intel or AMD",
  "bun-windows-arm64": "Windows, ARM",
  "bun-darwin-arm64": "macOS, Apple silicon",
  "bun-darwin-x64": "macOS, Intel",
  "bun-linux-x64": "Linux x64",
  "bun-linux-arm64": "Linux arm64",
  "bun-linux-x64-musl": "Alpine x64",
  "bun-linux-arm64-musl": "Alpine arm64",
};

const FORMAT_WORDS: Readonly<Record<InstallerFormat, string>> = {
  msi: "",
  pkg: "",
  deb: " for Debian and Ubuntu",
  rpm: " for Fedora and RHEL",
  apk: " package",
  sh: ", install.sh with no root",
};

const archiveFile = (version: string, target: Target): string =>
  `${PRODUCT_NAME}-${version}-${target}.tar.gz`;

/** Every file name a release of `version` can have, with what it is, in the order it is listed. */
function knownFiles(version: string): Map<string, FileKind> {
  const known = new Map<string, FileKind>();
  const targets = (Object.keys(PLATFORM_WORDS) as Target[]).filter((t) => TARGETS.includes(t));
  for (const target of targets) {
    for (const format of Object.keys(FORMAT_WORDS) as InstallerFormat[]) {
      const label = `${PLATFORM_WORDS[target]}${FORMAT_WORDS[format]}`;
      known.set(installerFile(version, target, format), {
        group: "Installers",
        label,
        marks: marksOf(target, format),
      });
    }
  }
  for (const format of ["deb", "rpm"] as const) {
    const label = `Desktop app, ${PLATFORM_WORDS["bun-linux-x64"]}${FORMAT_WORDS[format]}`;
    known.set(desktopPackageFile(version, "bun-linux-x64", format), {
      group: "Desktop app packages",
      label,
      marks: marksOf("bun-linux-x64", format),
    });
  }
  for (const target of targets) {
    known.set(archiveFile(version, target), {
      group: "Archives",
      label: PLATFORM_WORDS[target],
      marks: marksOf(target),
    });
  }
  known.set("SHA256SUMS", { group: "Checks", label: "SHA-256 of every file", marks: [] });
  known.set("SHA256SUMS.minisig", { group: "Checks", label: "Signature of SHA256SUMS", marks: [] });
  return known;
}

export type GroupedFiles = readonly {
  readonly group: FileKind["group"];
  readonly files: readonly (Omit<FileKind, "group"> & { readonly file: ReleaseFile })[];
}[];

/** A release's files in groups, each in reading order; a file of no known kind goes last. */
export function groupedFiles(release: SiteRelease): GroupedFiles {
  const known = knownFiles(release.version);
  const order = [...known.keys()];
  const byGroup = new Map<FileKind["group"], GroupedFiles[number]["files"]>();
  const place = (file: ReleaseFile) => {
    const at = order.indexOf(file.name);
    return at === -1 ? order.length : at;
  };
  for (const file of release.files.toSorted((a, b) => place(a) - place(b))) {
    const other: FileKind = { group: "Other files", label: file.name, marks: [] };
    const { group, label, marks } = known.get(file.name) ?? other;
    byGroup.set(group, [...(byGroup.get(group) ?? []), { label, marks, file }]);
  }
  return [...byGroup].map(([group, files]) => ({ group, files }));
}

/** One of a release's files by name. */
export const fileOf = (release: SiteRelease, name: string): ReleaseFile | undefined =>
  release.files.find((file) => file.name === name);

/** The installers a release must have before the download buttons offer it. */
const MAIN_INSTALLERS = [
  ["bun-windows-x64", "msi"],
  ["bun-darwin-arm64", "pkg"],
  ["bun-linux-x64", "deb"],
] as const;

/**
 * The newest release whose installers are attached. A release is published minutes before its
 * files are, and until then the one before it is what the download buttons offer.
 */
export const latestInstallable = (releases: readonly SiteRelease[]): SiteRelease | undefined =>
  releases.find((release) =>
    MAIN_INSTALLERS.every(([target, format]) =>
      fileOf(release, installerFile(release.version, target, format)),
    ),
  );

/** A size as people read it: decimal megabytes, or kilobytes for a small file. */
export const sizeText = (bytes: number): string =>
  bytes >= 1_000_000 ? `${Math.round(bytes / 1_000_000)} MB` : `${Math.ceil(bytes / 1000)} kB`;

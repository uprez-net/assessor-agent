import { HOMEPAGE } from "@aa/core";
import type { SiteRelease } from "#src/releases.ts";

const SHA = "a".repeat(64);

/** A release as GitHub's API gives it, with the files named. */
export const githubRelease = (tag: string, names: readonly string[], more: object = {}) => ({
  tag_name: tag,
  draft: false,
  prerelease: false,
  published_at: "2026-12-31T01:02:03Z",
  html_url: `${HOMEPAGE}/releases/tag/${tag}`,
  body: "### Fixed\r\n\r\n- One thing",
  assets: names.map((name) => ({
    name,
    size: 78_000_000,
    state: "uploaded",
    digest: `sha256:${SHA}`,
    browser_download_url: `${HOMEPAGE}/releases/download/${tag}/${name}`,
  })),
  ...more,
});

/** The installers the download buttons need, and the two files that check them. */
export const mainFiles = (version: string): string[] => [
  `assessor-agent-${version}-windows-x64.msi`,
  `assessor-agent-${version}-darwin-arm64.pkg`,
  `assessor-agent-${version}-linux-x64.deb`,
  "SHA256SUMS",
  "SHA256SUMS.minisig",
];

export const files = (release: SiteRelease | undefined): string[] =>
  release?.files.map(({ name }) => name) ?? [];

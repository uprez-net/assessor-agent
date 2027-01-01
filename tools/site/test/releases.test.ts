import { describe, expect, test } from "bun:test";
import { HOMEPAGE, type InstallerFormat, installerFile } from "@aa/core";
import { TARGETS } from "@aa/tools-build/targets";
import { downloadCards } from "#src/downloads.ts";
import { releasesPage } from "#src/pages/releases.ts";
import { groupedFiles, latestInstallable, parseReleases, sizeText } from "#src/releases.ts";
import { files, githubRelease, mainFiles } from "./support.ts";

const parse = (...releases: object[]) => parseReleases(JSON.stringify([releases]));

describe("the releases GitHub lists", () => {
  test("come newest first by version, in pages or as one list", () => {
    const listed = [
      githubRelease("v0.9.0", []),
      githubRelease("v0.10.0", []),
      githubRelease("v0.2.1", []),
    ];
    const tags = ["v0.10.0", "v0.9.0", "v0.2.1"];
    expect(parse(...listed).map(({ tag }) => tag)).toEqual(tags);
    expect(parseReleases(JSON.stringify(listed)).map(({ tag }) => tag)).toEqual(tags);
  });

  test("leave out drafts, pre-releases, other tags and files still uploading", () => {
    const uploading = githubRelease("v0.3.0", ["SHA256SUMS"]);
    for (const asset of uploading.assets) asset.state = "starter";
    const releases = parse(
      githubRelease("v1.0.0", [], { draft: true }),
      githubRelease("v0.9.9", [], { prerelease: true }),
      githubRelease("nightly", []),
      uploading,
    );
    expect(releases.map(({ tag }) => tag)).toEqual(["v0.3.0"]);
    expect(files(releases[0])).toEqual([]);
  });

  test("are refused when a file is served from anywhere but the project's releases", () => {
    const release = githubRelease("v0.1.0", ["a.msi"]);
    const [asset] = release.assets;
    if (asset) asset.browser_download_url = "https://example.com/a.msi";
    expect(() => parse(release)).toThrow("the releases file");
    expect(() => parseReleases("not json")).toThrow("not JSON");
  });
});

describe("the download buttons", () => {
  test("offer the newest release whose installers are attached", () => {
    const releases = parse(
      githubRelease("v0.9.2", []),
      githubRelease("v0.9.1", mainFiles("0.9.1")),
      githubRelease("v0.9.0", mainFiles("0.9.0")),
    );
    expect(latestInstallable(releases)?.tag).toBe("v0.9.1");
    expect(latestInstallable(parse(githubRelease("v0.1.1", ["SHA256SUMS"])))).toBeUndefined();
  });

  test("name only files the release has, one for each system and processor it can tell apart", () => {
    const formats: InstallerFormat[] = ["msi", "pkg", "deb", "rpm", "apk", "sh"];
    const every = TARGETS.flatMap((target) =>
      formats.map((f) => installerFile("0.9.1", target, f)),
    );
    const [full] = parse(githubRelease("v0.9.1", every));
    const [some] = parse(githubRelease("v0.9.1", mainFiles("0.9.1")));
    if (!full || !some) throw new Error("no release");
    const fits = downloadCards(full).flatMap(({ os, downloads }) =>
      downloads.flatMap(({ fits }) => (fits ? [`${os} ${fits.arch}`] : [])),
    );
    expect(fits).toEqual([
      "windows x64",
      "windows arm64",
      "macos arm64",
      "macos x64",
      "linux x64",
      "linux arm64",
    ]);
    const offered = downloadCards(some).flatMap(({ downloads }) =>
      downloads.map((d) => d.file.name),
    );
    expect(offered).toEqual(mainFiles("0.9.1").slice(0, 3));
  });
});

describe("the releases page", () => {
  const [release] = parse(
    githubRelease("v0.9.1", [
      "SHA256SUMS",
      "odd.txt",
      "assessor-agent-0.9.1-bun-linux-x64.tar.gz",
      "assessor-agent-0.9.1-linux-x64.rpm",
    ]),
  );
  if (!release) throw new Error("no release");

  test("groups every file, with one it does not know last", () => {
    const groups = groupedFiles(release).map(({ group, files }) => [group, files[0]?.marks]);
    expect(groups).toEqual([
      ["Installers", ["fedora", "redhat"]],
      ["Archives", ["linux"]],
      ["Checks", []],
      ["Other files", []],
    ]);
  });

  test("links each file and says the installers are not signed", () => {
    const page = releasesPage("/x/", [release]);
    for (const { url } of release.files) expect(page).toContain(`href="${url}"`);
    expect(page).toContain("not signed");
    expect(page).toContain('id="v0.9.1"');
  });

  test("shows markup in the notes as text and loads no picture from them", () => {
    const body =
      "<script>alert(1)</script>\n\n![x](https://example.com/x.png) [f](docs/tui.md) [j](javascript:alert)";
    const [hostile] = parse(githubRelease("v0.9.1", [], { body }));
    const page = releasesPage("/", hostile ? [hostile] : []);
    expect(page).not.toContain("<script>alert");
    expect(page).not.toContain("example.com");
    expect(page).not.toContain('href="javascript:');
    expect(page).toContain(`${HOMEPAGE}/blob/main/docs/tui.md`);
  });
});

test("sizes are in decimal units", () => {
  expect([sizeText(78_400_000), sizeText(1234), sizeText(0)]).toEqual(["78 MB", "2 kB", "0 kB"]);
});

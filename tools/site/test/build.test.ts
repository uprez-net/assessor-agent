import { afterAll, beforeAll, describe, expect, test } from "bun:test";
import { mkdtemp, rm } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { REPO_ROOT } from "@aa/tools-build/run";
import { buildSite } from "#src/build.ts";
import { parseSiteArgs } from "#src/cli-args.ts";
import { parseReleases } from "#src/releases.ts";
import { githubRelease, mainFiles } from "./support.ts";

const BASE = "/assessor-agent/";
let outDir = "";
let pages: string[] = [];
const read = (path: string) => Bun.file(join(outDir, path)).text();

beforeAll(async () => {
  outDir = await mkdtemp(join(tmpdir(), "aa-site-"));
  const releases = parseReleases(
    JSON.stringify([githubRelease("v0.9.1", mainFiles("0.9.1")), githubRelease("v0.1.1", [])]),
  );
  await buildSite({ root: REPO_ROOT, outDir, base: BASE, releases });
  pages = await Array.fromAsync(new Bun.Glob("**/*.html").scan({ cwd: outDir }));
});

afterAll(() => rm(outDir, { recursive: true, force: true }));

// The build itself fails on a broken link, heading or picture in the repository's own docs.
describe("the site built from this repository", () => {
  test("has the front page, the releases, the wiki and a page for a wrong address", () => {
    for (const page of ["index.html", "releases/index.html", "docs/index.html", "404.html"]) {
      expect(pages).toContain(page);
    }
    expect(pages).toContain(join("docs", "install-windows", "index.html"));
  });

  test("offers the latest installers with the warning and a mark for each system", async () => {
    const home = await read("index.html");
    for (const name of mainFiles("0.9.1"))
      expect(home).toContain(`/releases/download/v0.9.1/${name}"`);
    expect(home).toContain("These installers are not signed yet");
    for (const os of ["windows", "macos", "linux"]) {
      expect(home).toMatch(new RegExp(`<h3 id="get-${os}"><span class="icons"[^>]*><svg`));
    }
  });

  test("loads nothing from another site and runs no inline script", async () => {
    for (const page of pages) {
      const text = await read(page);
      expect(text).toContain("default-src &#39;none&#39;");
      expect(text).not.toMatch(/<script(?![^>]* src=)/);
      expect(text).not.toMatch(/ style="/);
      for (const [, url] of text.matchAll(/<(?:script|img|link)[^>]* (?:src|href)="([^"]*)"/g)) {
        expect(url).toStartWith(BASE);
      }
    }
  });

  test("has every file its pages load or link to on the site", async () => {
    const wanted = new Set<string>();
    for (const page of pages) {
      for (const [, url = ""] of (await read(page)).matchAll(/ (?:src|href)="(\/[^"#]*)/g)) {
        wanted.add(url.slice(BASE.length));
      }
    }
    const missing: string[] = [];
    for (const path of wanted) {
      const file = path === "" || path.endsWith("/") ? `${path}index.html` : path;
      if (!(await Bun.file(join(outDir, file)).exists())) missing.push(path);
    }
    expect(missing).toEqual([]);
  });
});

test("the command takes a releases file, a path and a folder under dist/", () => {
  expect(parseSiteArgs(["--releases", "r.json"])).toEqual({
    ok: true,
    args: { releases: "r.json", base: BASE, out: "dist/site" },
  });
  // GitHub gives the path without its last slash.
  expect(parseSiteArgs(["--releases", "r", "--base", "/x"])).toMatchObject({
    args: { base: "/x/" },
  });
  for (const wrong of [[], ["--base", "/"], ["--releases", "r", "--out", "docs"], ["--releases"]]) {
    expect(parseSiteArgs(wrong).ok).toBe(false);
  }
  expect(parseSiteArgs(["--releases", "r", "--base", '/"><'])).toMatchObject({ ok: false });
});

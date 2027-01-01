import { existsSync, statSync } from "node:fs";
import { cp, mkdir, rm } from "node:fs/promises";
import { basename, dirname, join } from "node:path";
import { DOCS_INDEX, docPages } from "#src/doc-pages.ts";
import { imageUrl, type LinkTargets, resolverFor } from "#src/links.ts";
import { type ImageSize, renderMarkdown } from "#src/markdown.ts";
import { docPage } from "#src/pages/doc.ts";
import { homePage } from "#src/pages/home.ts";
import { notFoundPage } from "#src/pages/not-found.ts";
import { releasesPage } from "#src/pages/releases.ts";
import { latestInstallable, type SiteRelease } from "#src/releases.ts";
import { searchIndex } from "#src/search.ts";
import { SiteError } from "#src/site.ts";

const ASSETS = join(import.meta.dir, "..", "assets");
const FUZZY = join(import.meta.dir, "client", "fuzzy.ts");
const ICON = "apps/desktop/src-tauri/icons/128x128.png";
const IMAGES = "docs/images";

export interface SiteInput {
  /** The repository's root, which the docs, pictures and icon are read from. */
  readonly root: string;
  readonly outDir: string;
  readonly base: string;
  readonly releases: readonly SiteRelease[];
}

const filesIn = async (root: string, pattern: string): Promise<string[]> =>
  (await Array.fromAsync(new Bun.Glob(pattern).scan({ cwd: root }))).sort();

async function imageSizes(root: string): Promise<Map<string, ImageSize>> {
  const sizes = new Map<string, ImageSize>();
  for (const path of await filesIn(root, `${IMAGES}/*.{webp,png,svg}`)) {
    const { width, height } = await new Bun.Image(
      await Bun.file(join(root, path)).arrayBuffer(),
    ).metadata();
    sizes.set(path, { width, height });
  }
  return sizes;
}

/** A TypeScript file as the plain module a browser runs. */
const browserScript = async (path: string): Promise<string> =>
  new Bun.Transpiler({ loader: "ts", target: "browser" }).transformSync(
    await Bun.file(path).text(),
  );

function inRepo(root: string, path: string): "file" | "folder" | undefined {
  const full = join(root, path);
  if (path.startsWith("..") || !existsSync(full)) return undefined;
  return statSync(full).isDirectory() ? "folder" : "file";
}

/**
 * Builds the whole site into `outDir`, which is emptied first, and says how many pages it has. It
 * reads only files: the releases are given, so nothing here uses the network.
 */
export async function buildSite({ root, outDir, base, releases }: SiteInput): Promise<number> {
  const read = (path: string) => Bun.file(join(root, path)).text();
  const pages = await docPages({ files: await filesIn(root, "docs/**/*.md"), read });
  const sources = new Map(
    await Promise.all(pages.map(async (page) => [page.source, await read(page.source)] as const)),
  );
  const markdownOf = (source: string) => sources.get(source) ?? "";

  // The headings first, so a link can be checked against a page that is rendered later.
  const unresolved = { link: (href: string) => href, image: (src: string) => ({ src }) };
  const ids = new Map(
    pages.map(({ source, url }) => [
      url,
      new Set(renderMarkdown(markdownOf(source), unresolved).headings.map(({ id }) => id)),
    ]),
  );
  const targets: LinkTargets = {
    base,
    pages: new Map(pages.map((page) => [page.source, page.url])),
    ids: new Map([...ids, ["", new Set(["download"])], ["releases/", new Set()]]),
    images: await imageSizes(root),
    inRepo: (path) => inRepo(root, path),
  };
  const imageSize = (name: string): ImageSize => {
    const size = targets.images.get(`${IMAGES}/${name}.webp`);
    if (size === undefined) throw new SiteError(`no picture ${name} in ${IMAGES}`);
    return size;
  };
  const rendered = pages.map((page) => ({
    page,
    rendered: renderMarkdown(markdownOf(page.source), resolverFor(page.source, targets)),
  }));

  const written = new Map<string, string>([
    ["index.html", homePage({ base, release: latestInstallable(releases), imageSize })],
    ["releases/index.html", releasesPage(base, releases)],
    ["404.html", notFoundPage(base)],
    ["assets/search.js", searchIndex(rendered.filter(({ page }) => page.source !== DOCS_INDEX))],
    ["assets/fuzzy.js", await browserScript(FUZZY)],
    ...rendered.map(({ page, rendered: body }): [string, string] => [
      `${page.url}index.html`,
      docPage(base, pages, page, body),
    ]),
  ]);
  await rm(outDir, { recursive: true, force: true });
  await mkdir(outDir, { recursive: true });
  await cp(ASSETS, join(outDir, "assets"), { recursive: true });
  await cp(join(root, ICON), join(outDir, "assets", "icon.png"));
  for (const path of targets.images.keys())
    await cp(join(root, path), join(outDir, imageUrl(path)));
  for (const [path, text] of written) await Bun.write(join(outDir, path), text);
  return [...written.keys()].filter(
    (path) => basename(path) === "index.html" && dirname(path) !== "",
  ).length;
}

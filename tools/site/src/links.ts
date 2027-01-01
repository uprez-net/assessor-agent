import { posix } from "node:path";
import type { ImageSize, Resolver } from "#src/markdown.ts";
import { SITE_URL, SiteError, sourceUrl } from "#src/site.ts";

/** What a link can point at: the site's pages, each with its headings, and the repository. */
export interface LinkTargets {
  /** The path the site is served under, with a `/` at both ends. */
  readonly base: string;
  /** Page address by source file, from the site's base. */
  readonly pages: ReadonlyMap<string, string>;
  /** Heading ids by page address. */
  readonly ids: ReadonlyMap<string, ReadonlySet<string>>;
  /** Pictures the site carries, by file, with their size. */
  readonly images: ReadonlyMap<string, ImageSize>;
  /** What a path of the repository is, if it is there. */
  readonly inRepo: (path: string) => "file" | "folder" | undefined;
}

const ABSOLUTE = /^(?:https?|mailto):/;

/** Where `docs/images/<name>` is served, from the site's base. */
export const imageUrl = (path: string): string => path.replace(/^docs\//, "");

/**
 * Turns the links of one Markdown file into links of the site: a page that is on the site, else
 * the file on GitHub. A link to nothing is an error.
 */
export function resolverFor(source: string, targets: LinkTargets): Resolver {
  const broken = (href: string, why: string) => new SiteError(`${source}: ${href}: ${why}`);

  const onSite = (href: string, url: string, hash: string): string => {
    const ids = targets.ids.get(url);
    if (ids === undefined) throw broken(href, "no such page on the site");
    if (hash !== "" && !ids.has(hash)) throw broken(href, "no such heading");
    return `${targets.base}${url}${hash === "" ? "" : `#${hash}`}`;
  };

  return {
    link(href) {
      const [path = "", hash = ""] = href.split("#", 2);
      if (href.startsWith(SITE_URL)) return onSite(href, path.slice(SITE_URL.length), hash);
      if (ABSOLUTE.test(href)) return href;
      const file = path === "" ? source : posix.join(posix.dirname(source), path);
      const folder = file.replace(/\/$/, "");
      const page = targets.pages.get(file) ?? targets.pages.get(`${folder}/README.md`);
      if (page !== undefined) return onSite(href, page, hash);
      const found = targets.inRepo(folder);
      if (found === undefined) throw broken(href, "no such file in the repository");
      return sourceUrl(folder, found === "folder");
    },
    image(src) {
      const file = posix.join(posix.dirname(source), src);
      const size = targets.images.get(file);
      if (size === undefined) throw broken(src, "no such picture in docs/images");
      return { src: `${targets.base}${imageUrl(file)}`, size };
    },
  };
}

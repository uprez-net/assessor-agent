import { posix } from "node:path";
import { SiteError } from "#src/site.ts";

/** The file whose headings and links are the wiki's menu. */
export const DOCS_INDEX = "docs/README.md";

/** One page of the wiki. */
export interface DocPage {
  /** The Markdown file, from the repository's root. */
  readonly source: string;
  /** Its address from the site's base, such as `docs/overview/`. */
  readonly url: string;
  readonly title: string;
  readonly summary: string;
  readonly group: string;
  /** True for a page its folder's README brought in, listed under that README's page. */
  readonly nested: boolean;
}

const LISTED = /^- \[([^\]]+)\]\(([^)]+\.md)\)(?:: (.*))?$/;

/** `docs/tui.md` at `docs/tui/`, a README at its folder, a root file under `docs/` in lower case. */
export function docUrl(source: string): string {
  const inDocs = source.startsWith("docs/") ? source : `docs/${source.toLowerCase()}`;
  return inDocs.replace(/(?:readme)?\.md$/i, "").replace(/([^/])$/, "$1/");
}

/** The first heading of a Markdown file, which titles a page the index does not name. */
export const titleOf = (markdown: string, fallback: string): string =>
  /^# (.+)$/m.exec(markdown)?.[1]?.trim() ?? fallback;

/** What the menu needs to read of the repository. */
export interface DocSource {
  /** Every Markdown file under `docs/`, from the repository's root. */
  readonly files: readonly string[];
  readonly read: (path: string) => Promise<string>;
}

/** The other Markdown files beside a listed README of a folder in `docs/`, as its nested pages. */
async function nestedPages(readme: string, group: string, docs: DocSource): Promise<DocPage[]> {
  const folder = posix.dirname(readme);
  if (posix.basename(readme) !== "README.md" || !folder.startsWith("docs/")) return [];
  const beside = docs.files.filter((f) => posix.dirname(f) === folder && f !== readme).sort();
  return Promise.all(
    beside.map(async (source) => ({
      source,
      url: docUrl(source),
      title: titleOf(await docs.read(source), source),
      summary: "",
      group,
      nested: true,
    })),
  );
}

/**
 * The wiki's pages, in the order `docs/README.md` lists them: each `##` heading there is a group
 * and each bullet link a page. A file under `docs/` that it does not reach is an error, so a new
 * guide cannot be left out of the site unnoticed.
 */
export async function docPages(docs: DocSource): Promise<DocPage[]> {
  const index = await docs.read(DOCS_INDEX);
  const pages: DocPage[] = [
    {
      source: DOCS_INDEX,
      url: docUrl(DOCS_INDEX),
      title: "All pages",
      summary: "",
      group: "",
      nested: false,
    },
  ];
  let group = "";
  for (const line of index.split("\n")) {
    if (line.startsWith("## ")) group = line.slice(3).trim();
    const [, title, href, summary] = LISTED.exec(line) ?? [];
    if (title === undefined || href === undefined) continue;
    const source = posix.join("docs", href);
    const page = { source, url: docUrl(source), title, summary: summary ?? "", group };
    pages.push({ ...page, nested: false }, ...(await nestedPages(source, group, docs)));
  }
  const known = new Set(pages.map((page) => page.source));
  const left = docs.files.filter((file) => !known.has(file));
  if (left.length > 0) throw new SiteError(`not listed in ${DOCS_INDEX}: ${left.join(", ")}`);
  return pages;
}

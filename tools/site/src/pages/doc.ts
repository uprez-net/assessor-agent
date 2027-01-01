import type { DocPage } from "#src/doc-pages.ts";
import { type Html, html } from "#src/html.ts";
import { icons, type Mark } from "#src/icons.ts";
import { pageHtml } from "#src/layout.ts";
import type { Heading, Rendered } from "#src/markdown.ts";
import { sourceUrl } from "#src/site.ts";

/** Pages in the order of the menu, one list for each group. */
export function grouped(pages: readonly DocPage[]): [string, DocPage[]][] {
  const groups = new Map<string, DocPage[]>();
  for (const page of pages) groups.set(page.group, [...(groups.get(page.group) ?? []), page]);
  return [...groups];
}

/** The install guides carry their system's mark in the menu. */
const GUIDE_MARKS: Readonly<Record<string, readonly Mark[]>> = {
  "docs/install-windows/": ["windows"],
  "docs/install-macos/": ["apple"],
  "docs/install-linux/": ["linux"],
};

function menu(base: string, pages: readonly DocPage[], current: DocPage): Html {
  const item = (page: DocPage) =>
    html`<li${page.nested ? html` class="nested"` : ""}><a href="${base}${page.url}"${page === current ? html` aria-current="page"` : ""}>${icons(GUIDE_MARKS[page.url] ?? [])}${page.title}</a></li>
`;
  // A folder's pages are listed only while one of them is open: there are many decision records.
  const folder = current.url.split("/").slice(0, 2).join("/");
  const shown = pages.filter((page) => !page.nested || page.url.startsWith(`${folder}/`));
  return html`<nav class="menu" id="menu" aria-label="Documentation">
${grouped(shown).map(
  ([group, list]) => html`${group === "" ? "" : html`<h2>${group}</h2>`}<ul>
${list.map(item)}</ul>
`,
)}</nav>`;
}

const contents = (headings: readonly Heading[]): Html =>
  html`<ul>
${headings.map(
  ({ level, id, text }) => html`<li class="l${level}"><a href="#${id}">${text}</a></li>
`,
)}</ul>`;

const step = (base: string, page: DocPage | undefined, label: string, rel: "prev" | "next") =>
  page === undefined
    ? ""
    : html`<a class="${rel}" rel="${rel}" href="${base}${page.url}"><small>${label}</small>${page.title}</a>`;

/** One page of the wiki: the menu, the document, its headings, and the pages before and after. */
export function docPage(
  base: string,
  pages: readonly DocPage[],
  page: DocPage,
  rendered: Rendered,
): string {
  const at = pages.indexOf(page);
  const headings = rendered.headings.filter(({ level }) => level === 2 || level === 3);
  const main = html`<div class="wiki">
<button type="button" class="menu-button js-only" aria-expanded="false" aria-controls="menu">Browse the documentation</button>
${menu(base, pages, page)}
<article class="prose">
${headings.length > 2 ? html`<details class="toc-inline"><summary>On this page</summary>${contents(headings)}</details>` : ""}
${rendered.body}
<p class="source"><a href="${sourceUrl(page.source)}">This page's source on GitHub</a></p>
<nav class="steps" aria-label="Pages before and after">${step(base, pages[at - 1], "Before", "prev")}${step(base, pages[at + 1], "Next", "next")}</nav>
</article>
${headings.length > 2 ? html`<nav class="toc" aria-label="On this page"><h2>On this page</h2>${contents(headings)}</nav>` : ""}
</div>`;
  return pageHtml({
    base,
    title: page.title,
    description: page.summary === "" ? `Assessor Agent documentation: ${page.title}` : page.summary,
    active: "docs",
    main,
  });
}

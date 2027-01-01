import type { DocPage } from "#src/doc-pages.ts";
import { type Html, html } from "#src/html.ts";
import { icons } from "#src/icons.ts";
import { pageHtml } from "#src/layout.ts";
import type { Heading, Rendered } from "#src/markdown.ts";
import { sourceUrl } from "#src/site.ts";

/** Pages in the order of the menu, one list for each group. */
export function grouped(pages: readonly DocPage[]): [string, DocPage[]][] {
  const groups = new Map<string, DocPage[]>();
  for (const page of pages) groups.set(page.group, [...(groups.get(page.group) ?? []), page]);
  return [...groups];
}

/** The icon of a group of the menu, by its heading in docs/README.md; a new group has none. */
const GROUP_ICONS: Readonly<Record<string, string>> = {
  "Start here": "compass",
  Install: "download",
  Models: "cpu",
  "Using it": "app-window",
  Help: "life-buoy",
  Security: "shield-check",
  "Building it": "wrench",
  "Checks by people": "clipboard-check",
};

/** The icon of the pages that are for one system or one app. */
const PAGE_ICONS: Readonly<Record<string, string>> = {
  "docs/": "list",
  "docs/install-windows/": "windows",
  "docs/install-macos/": "apple",
  "docs/install-linux/": "linux",
};

/** The icon a table has for `key`, if it has one. */
const iconOf = (table: Readonly<Record<string, string>>, key: string): Html => {
  const name = table[key];
  return name === undefined ? icons() : icons(name);
};

function menu(base: string, pages: readonly DocPage[], current: DocPage): Html {
  const item = (page: DocPage) =>
    html`<li${page.nested ? html` class="nested"` : ""}><a href="${base}${page.url}"${page === current ? html` aria-current="page"` : ""}>${iconOf(PAGE_ICONS, page.url)}${page.title}</a></li>
`;
  // A folder's pages are listed only while one of them is open: there are many decision records.
  const folder = current.url.split("/").slice(0, 2).join("/");
  const shown = pages.filter((page) => !page.nested || page.url.startsWith(`${folder}/`));
  return html`<nav class="menu" id="menu" aria-label="Documentation">
<div class="menu-head js-only"><strong>Documentation</strong><button type="button" class="tool" data-menu-close aria-label="Close the menu">${icons("x")}</button></div>
${grouped(shown).map(
  ([
    group,
    list,
  ]) => html`${group === "" ? "" : html`<h2>${iconOf(GROUP_ICONS, group)}${group}</h2>`}<ul>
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
    : html`<a class="${rel}" rel="${rel}" href="${base}${page.url}"><small>${rel === "prev" ? icons("arrow-left") : ""}${label}${rel === "next" ? icons("arrow-right") : ""}</small>${page.title}</a>`;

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
<button type="button" class="menu-button js-only" aria-expanded="false" aria-controls="menu">${icons("panel-left")}<span>${page.group === "" ? "Documentation" : page.group}</span><strong>${page.title}</strong></button>
${menu(base, pages, page)}
<div class="backdrop" data-menu-close></div>
<article class="prose">
${headings.length > 2 ? html`<details class="toc-inline"><summary>${icons("list")}On this page</summary>${contents(headings)}</details>` : ""}
${rendered.body}
<p class="source"><a href="${sourceUrl(page.source)}">${icons("github")} This page's source on GitHub</a></p>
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

import { describe, expect, test } from "bun:test";
import fc from "fast-check";
import { DOCS_INDEX, docPages, docUrl } from "#src/doc-pages.ts";
import { html } from "#src/html.ts";
import { type LinkTargets, resolverFor } from "#src/links.ts";
import { renderMarkdown } from "#src/markdown.ts";
import { searchIndex } from "#src/search.ts";

const INDEX = `# Documentation
## Use
- [The terminal](tui.md): Keys and commands.
- [Decisions](decisions/README.md)
## Project
- [Contributing](../CONTRIBUTING.md): How to help.
`;

const SOURCES: Record<string, string> = {
  [DOCS_INDEX]: INDEX,
  "docs/tui.md": "# TUI",
  "docs/decisions/README.md": "# Decisions",
  "docs/decisions/0001-a.md": "# 0001: A choice",
};
const source = (sources: Record<string, string>) => ({
  files: Object.keys(sources),
  read: async (path: string) => sources[path] ?? "",
});

describe("the wiki's menu", () => {
  test("is docs/README.md: its headings, its links and the pages beside a linked README", async () => {
    const pages = await docPages(source(SOURCES));
    expect(pages.map(({ url, title, group, nested }) => [url, title, group, nested])).toEqual([
      ["docs/", "All pages", "", false],
      ["docs/tui/", "The terminal", "Use", false],
      ["docs/decisions/", "Decisions", "Use", false],
      ["docs/decisions/0001-a/", "0001: A choice", "Use", true],
      ["docs/contributing/", "Contributing", "Project", false],
    ]);
  });

  test("refuses a page that is not in it", async () => {
    const pages = docPages(source({ ...SOURCES, "docs/lost.md": "# Lost" }));
    await expect(pages).rejects.toThrow("docs/lost.md");
  });

  test("gives each kind of file its address", () => {
    expect(["docs/README.md", "SECURITY.md", "changelog/README.md"].map(docUrl)).toEqual([
      "docs/",
      "docs/security/",
      "docs/changelog/",
    ]);
  });
});

const TARGETS: LinkTargets = {
  base: "/base/",
  pages: new Map([
    ["docs/tui.md", "docs/tui/"],
    ["docs/decisions/README.md", "docs/decisions/"],
  ]),
  ids: new Map([
    ["docs/tui/", new Set(["keys"])],
    ["docs/decisions/", new Set<string>()],
    ["", new Set(["download"])],
  ]),
  images: new Map([["docs/images/home.webp", { width: 16, height: 10 }]]),
  inRepo: (path) => ({ "tools/site": "folder" as const, LICENSE: "file" as const })[path],
};

describe("links", () => {
  const { link, image } = resolverFor("docs/tui.md", TARGETS);

  test("lead to the site's pages, else to the file on GitHub", () => {
    expect(link("#keys")).toBe("/base/docs/tui/#keys");
    expect(link("decisions/")).toBe("/base/docs/decisions/");
    expect(link("https://uprez-net.github.io/assessor-agent/#download")).toBe("/base/#download");
    expect(link("../LICENSE")).toEndWith("/blob/main/LICENSE");
    expect(link("../tools/site")).toEndWith("/tree/main/tools/site");
    expect(link("https://bun.sh")).toBe("https://bun.sh");
    expect(image("images/home.webp")).toEqual({
      src: "/base/images/home.webp",
      size: { width: 16, height: 10 },
    });
  });

  test("to nothing stop the build", () => {
    expect(() => link("gone.md")).toThrow("docs/tui.md: gone.md: no such file");
    expect(() => link("tui.md#gone")).toThrow("no such heading");
    expect(() => link("https://uprez-net.github.io/assessor-agent/gone/")).toThrow("no such page");
    expect(() => image("images/gone.webp")).toThrow("no such picture");
  });
});

describe("rendering", () => {
  const same = { link: (href: string) => href, image: (src: string) => ({ src }) };

  test("reads the headings and the text under each", () => {
    const { headings, sections } = renderMarkdown(
      "# A & B\n\nFirst `x`.\n\n## Two\n\n- One\n- Two",
      same,
    );
    expect(headings.map(({ level, text }) => [level, text])).toEqual([
      [1, "A & B"],
      [2, "Two"],
    ]);
    expect(sections.map(({ heading, text }) => [heading, text])).toEqual([
      ["", ""],
      ["A & B", "First x."],
      ["Two", "One Two"],
    ]);
  });

  test("gives a marked quote its colour, icon and title, and leaves another quote alone", () => {
    const { body } = renderMarkdown("> [!WARNING]\n> Check it.\n\n> Said by someone", same);
    expect(body.text).toContain('<blockquote class="note warning"><p class="note-title"><span');
    expect(body.text).toContain("Warning</p>\n<p>Check it.");
    expect(body.text).toContain("<blockquote>");
    expect(body.text).not.toContain("[!");
  });

  test("lets a wide table scroll inside itself", () => {
    const { body } = renderMarkdown("| a | b |\n|---|---|\n| 1 | 2 |", same);
    expect(body.text).toContain('<div class="scroll" tabindex="0"><table>');
  });

  test("never lets raw HTML through as markup", () => {
    const { body } = renderMarkdown('<img src=x onerror="alert(1)">\n\na <script>b</script>', same);
    expect(body.text).not.toMatch(/<(?:img|script)/);
  });

  test("escapes whatever goes into a template", () => {
    fc.assert(
      fc.property(fc.string(), (text) => {
        expect(html`${text}`.text).not.toMatch(/[<>"']/);
      }),
    );
  });
});

test("the search index is a script that sets one list", () => {
  const rendered = renderMarkdown("# TUI\n\nIntro\n\n## Keys\n\nPress q", {
    link: (href) => href,
    image: (src) => ({ src }),
  });
  const page = {
    source: "docs/tui.md",
    url: "docs/tui/",
    title: "TUI",
    summary: "",
    group: "",
    nested: false,
  };
  const script = searchIndex([{ page, rendered }]);
  const entries = JSON.parse(script.slice("window.SITE_SEARCH=".length, -2));
  expect(entries).toEqual([
    { u: "docs/tui/#tui", p: "TUI", h: "", t: "Intro" },
    { u: "docs/tui/#keys", p: "TUI", h: "Keys", t: "Press q" },
  ]);
});

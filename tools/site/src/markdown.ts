import { Html, html } from "#src/html.ts";
import { icons } from "#src/icons.ts";

export interface Heading {
  readonly level: number;
  readonly id: string;
  readonly text: string;
}

/** A stretch of a page under one heading, as search finds it. */
export interface Section {
  readonly id: string;
  readonly heading: string;
  readonly text: string;
}

export interface Rendered {
  readonly body: Html;
  readonly headings: readonly Heading[];
  readonly sections: readonly Section[];
}

/** What becomes of the links and pictures a page names. */
export interface Resolver {
  readonly link: (href: string) => string;
  readonly image: (src: string) => { readonly src: string; readonly size?: ImageSize | undefined };
}

export interface ImageSize {
  readonly width: number;
  readonly height: number;
}

const NAMED: Readonly<Record<string, string>> = {
  amp: "&",
  lt: "<",
  gt: ">",
  quot: '"',
  "#39": "'",
};
/** Text as the rewriter hands it over, still escaped, as plain text. */
const plain = (text: string): string =>
  text.replace(/&(amp|lt|gt|quot|#39);/g, (_, name: string) => NAMED[name] ?? "");

const tidy = (text: string): string => plain(text).replace(/\s+/g, " ").trim();

const HEADINGS = "h1, h2, h3, h4, h5, h6";

/** The headings and the text under each, read from rendered HTML. */
function outline(markup: string): Pick<Rendered, "headings" | "sections"> {
  const headings: { level: number; id: string; text: string }[] = [];
  const sections: { id: string; heading: string; text: string }[] = [
    { id: "", heading: "", text: "" },
  ];
  let inHeading = false;
  new HTMLRewriter()
    .on(HEADINGS, {
      element(element) {
        inHeading = true;
        const id = element.getAttribute("id") ?? "";
        headings.push({ level: Number(element.tagName.slice(1)), id, text: "" });
        sections.push({ id, heading: "", text: "" });
        element.onEndTag(() => {
          inHeading = false;
        });
      },
    })
    .on("p, li, td, th, pre", {
      element(element) {
        element.onEndTag(() => {
          const last = sections.at(-1);
          if (last !== undefined) last.text += " ";
        });
      },
    })
    .onDocument({
      text(chunk) {
        const section = sections.at(-1);
        const heading = headings.at(-1);
        if (inHeading && heading !== undefined) heading.text += chunk.text;
        else if (section !== undefined) section.text += chunk.text;
      },
    })
    .transform(markup);
  const named = headings.map((heading) => ({ ...heading, text: tidy(heading.text) }));
  return {
    headings: named,
    sections: sections.map((section, index) => ({
      id: section.id,
      heading: named[index - 1]?.text ?? "",
      text: tidy(section.text),
    })),
  };
}

/** The kinds of note GitHub's Markdown has, each with its icon. Their colours are in site.css. */
const NOTES: Readonly<Record<string, string>> = {
  note: "info",
  tip: "lightbulb",
  important: "message-square-exclamation-point",
  warning: "triangle-exclamation-point",
  caution: "octagon-exclamation-point",
};

/** Turns a quote that starts with `[!NOTE]` or its like into a note with a title. */
const colourNotes = (markup: string): string =>
  markup.replace(
    /<blockquote>\s*<p>\[!(NOTE|TIP|IMPORTANT|WARNING|CAUTION)\]\s*/g,
    (_, name: string) => {
      const kind = name.toLowerCase();
      const title = `${name.slice(0, 1)}${kind.slice(1)}`;
      return html`<blockquote class="note ${kind}"><p class="note-title">${icons(NOTES[kind] ?? "info")}${title}</p>
<p>`.text;
    },
  );

/** Sends each link and picture where the site has it, and lets a wide table scroll by itself. */
function rewrite(markup: string, resolver: Resolver): string {
  return new HTMLRewriter()
    .on("a[href]", {
      element(element) {
        element.setAttribute("href", resolver.link(plain(element.getAttribute("href") ?? "")));
      },
    })
    .on("img", {
      element(element) {
        const { src, size } = resolver.image(plain(element.getAttribute("src") ?? ""));
        element.setAttribute("src", src);
        element.setAttribute("loading", "lazy");
        if (size !== undefined) {
          element.setAttribute("width", String(size.width));
          element.setAttribute("height", String(size.height));
        }
        element.before(`<a class="shot" href="${src}">`, { html: true });
        element.after("</a>", { html: true });
      },
    })
    .on("table", {
      element(element) {
        element.before('<div class="scroll" tabindex="0">', { html: true });
        element.after("</div>", { html: true });
      },
    })
    .transform(markup);
}

/**
 * Markdown as HTML for the site. Raw HTML in it is shown as text, never as markup, so release
 * notes from GitHub cannot bring in a script.
 */
export function renderMarkdown(markdown: string, resolver: Resolver): Rendered {
  const markup = colourNotes(
    Bun.markdown.html(markdown, {
      headings: { ids: true },
      autolinks: true,
      noHtmlBlocks: true,
      noHtmlSpans: true,
    }),
  );
  return { body: new Html(rewrite(markup, resolver)), ...outline(markup) };
}

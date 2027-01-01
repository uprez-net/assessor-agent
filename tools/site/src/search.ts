import type { DocPage } from "#src/doc-pages.ts";
import type { Rendered } from "#src/markdown.ts";

/** The most text of one section the search index carries; what follows is found by its heading. */
const MAX_SECTION_TEXT = 700;

/**
 * The search index as a script that sets one global. The page loads it with a `<script>` the
 * first time someone searches, so the site needs no request of its own making.
 */
export function searchIndex(
  pages: readonly { readonly page: DocPage; readonly rendered: Rendered }[],
): string {
  const entries = pages.flatMap(({ page, rendered }) =>
    rendered.sections
      .filter((section) => section.text !== "" || section.heading !== "")
      .map((section) => ({
        u: section.id === "" ? page.url : `${page.url}#${section.id}`,
        p: page.title,
        h: section.heading === page.title ? "" : section.heading,
        t: section.text.slice(0, MAX_SECTION_TEXT),
      })),
  );
  return `window.SITE_SEARCH=${JSON.stringify(entries)};\n`;
}

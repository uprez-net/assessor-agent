import type { SearchEntry } from "#src/client/fuzzy.ts";
import type { DocPage } from "#src/doc-pages.ts";
import type { Rendered } from "#src/markdown.ts";

/**
 * The search index as a script that sets one global. The page loads it with a `<script>` the
 * first time someone searches, so the site needs no request of its own making.
 */
export function searchIndex(
  pages: readonly { readonly page: DocPage; readonly rendered: Rendered }[],
): string {
  const entries: SearchEntry[] = pages.flatMap(({ page, rendered }) =>
    rendered.sections
      .filter((section) => section.text !== "" || section.heading !== "")
      .map((section) => ({
        u: section.id === "" ? page.url : `${page.url}#${section.id}`,
        p: page.title,
        h: section.heading === page.title ? "" : section.heading,
        t: section.text,
      })),
  );
  return `window.SITE_SEARCH=${JSON.stringify(entries)};\n`;
}

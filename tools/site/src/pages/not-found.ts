import { html } from "#src/html.ts";
import { pageHtml } from "#src/layout.ts";

/** What GitHub Pages serves for an address the site does not have. */
export const notFoundPage = (base: string): string =>
  pageHtml({
    base,
    title: "Page not found",
    description: "There is no page at this address.",
    main: html`<div class="page">
<h1>There is no page at this address</h1>
<p>It may have moved. Look for it in the <a href="${base}docs/">documentation</a>, or go to the <a href="${base}">front page</a>.</p>
</div>`,
  });

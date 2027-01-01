import { DISPLAY_NAME, HOMEPAGE } from "@aa/core";
import { type Html, html } from "#src/html.ts";
import { icons } from "#src/icons.ts";
import { ISSUES_URL } from "#src/site.ts";

export interface PageFrame {
  readonly base: string;
  /** The page's own title; the home page has none. */
  readonly title?: string;
  readonly description: string;
  readonly active?: "docs" | "releases";
  readonly main: Html;
}

/**
 * The policy each page carries. Everything it loads is its own: no other site, no inline script
 * and no connection of any kind.
 */
const POLICY = [
  "default-src 'none'",
  "img-src 'self'",
  "style-src 'self'",
  "script-src 'self'",
  "base-uri 'none'",
  "form-action 'none'",
].join("; ");

const navLink = (href: string, icon: string, label: string, current = false): Html =>
  html`<a href="${href}"${current ? html` aria-current="page"` : ""}>${icons(icon)}${label}</a>`;

/** A whole page: head, top bar, its own content, footer and the search dialog. */
export function pageHtml({ base, title, description, active, main }: PageFrame): string {
  const full =
    title === undefined ? `${DISPLAY_NAME} for IRAP assessments` : `${title} · ${DISPLAY_NAME}`;
  return html`<!doctype html>
<html lang="en-AU" data-base="${base}">
<head>
<meta charset="utf-8">
<meta name="viewport" content="width=device-width, initial-scale=1">
<meta http-equiv="Content-Security-Policy" content="${POLICY}">
<meta name="referrer" content="no-referrer">
<meta name="color-scheme" content="light dark">
<title>${full}</title>
<meta name="description" content="${description}">
<meta property="og:title" content="${full}">
<meta property="og:description" content="${description}">
<link rel="icon" type="image/png" href="${base}assets/icon.png">
<link rel="stylesheet" href="${base}assets/site.css">
<link rel="stylesheet" href="${base}assets/pages.css">
<script src="${base}assets/theme.js"></script>
<script src="${base}assets/site.js" type="module"></script>
</head>
<body>
<a class="skip" href="#main">Skip to the content</a>
<header class="top">
<a class="brand" href="${base}"><img src="${base}assets/icon.png" alt="" width="28" height="28">${DISPLAY_NAME}</a>
<nav id="site-menu" aria-label="Site">
${navLink(`${base}#download`, "download", "Download")}
${navLink(`${base}docs/`, "book-open", "Docs", active === "docs")}
${navLink(`${base}releases/`, "tag", "Releases", active === "releases")}
${navLink(HOMEPAGE, "github", "GitHub")}
</nav>
<div class="tools">
<button type="button" class="tool js-only" data-search aria-label="Search">${icons("search")}<span class="label">Search</span><kbd>/</kbd></button>
<button type="button" class="tool js-only" data-theme-toggle aria-label="Change between light and dark"><span class="to-light">${icons("sun")}</span><span class="to-dark">${icons("moon")}</span></button>
<button type="button" class="tool js-only site-menu-button" aria-label="Menu" aria-expanded="false" aria-controls="site-menu">${icons("menu")}</button>
</div>
</header>
<main id="main">
${main}
</main>
<footer class="foot">
<p>${DISPLAY_NAME} is a working name. IRAP is a program of the Australian Signals Directorate. This project is not affiliated with, certified or endorsed by ASD.</p>
<p class="links"><a href="${HOMEPAGE}">${icons("github")}Source code</a> <a href="${ISSUES_URL}">${icons("bug")}Issues</a> <a href="${base}docs/security/">${icons("shield-check")}Report a vulnerability</a> <a href="${base}docs/website/">${icons("info")}About this site</a></p>
</footer>
<dialog class="search" aria-label="Search the documentation">
<form method="dialog"><input type="search" placeholder="Search the documentation" aria-label="Search the documentation" autocomplete="off" spellcheck="false"><button aria-label="Close">${icons("x")}</button></form>
<p class="search-status" role="status"></p>
<ol class="results"></ol>
</dialog>
</body>
</html>
`.text;
}

/** The warning beside every download: what the installers are not, and what to do about it. */
export const unsignedNote = (
  base: string,
): Html => html`<aside class="warn" aria-label="About these installers">
<h3>${icons("triangle-exclamation-point")}These installers are not signed yet</h3>
<p>Your device might not trust them. Windows and macOS will say the publisher can't be verified, because the project has no code-signing certificate so far. Check the file before you open it.</p>
<ul>
<li>${icons("windows")}<span><strong>Windows:</strong> on "Windows protected your PC", choose <strong>More info</strong>, then <strong>Run anyway</strong>.</span></li>
<li>${icons("apple")}<span><strong>macOS:</strong> try to open it once, then go to <strong>System Settings</strong>, <strong>Privacy &amp; Security</strong> and choose <strong>Open Anyway</strong>.</span></li>
<li>${icons("linux")}<span><strong>Linux:</strong> nothing blocks it, but Alpine needs <code>--allow-untrusted</code>.</span></li>
</ul>
<p>${icons("shield-check")} <a href="${base}docs/install/#1-check-the-file">How to check the file</a> against the release's signed checksums.</p>
</aside>`;

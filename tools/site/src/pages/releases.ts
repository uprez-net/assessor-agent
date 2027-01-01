import { type Html, html } from "#src/html.ts";
import { icons } from "#src/icons.ts";
import { pageHtml, unsignedNote } from "#src/layout.ts";
import { renderMarkdown } from "#src/markdown.ts";
import { type FileKind, groupedFiles, type SiteRelease, sizeText } from "#src/releases.ts";
import { RELEASES_URL, sourceUrl } from "#src/site.ts";

/**
 * Release notes come from GitHub, where anyone who can edit a release can write them: their links
 * stay as they are, or lead to the repository, and a picture is never loaded from elsewhere.
 */
const NOTES = {
  link: (href: string) => {
    if (/^https:\/\//.test(href)) return href;
    return sourceUrl(href.replace(/^(?:\.\.?\/)+/, "").replace(/^[a-z]+:/i, ""));
  },
  image: () => ({ src: "" }),
};

/** A release's `SHA256SUMS` lines, from the digests GitHub gives for its files. */
const sums = (release: SiteRelease): string =>
  release.files
    .flatMap(({ name, sha256 }) => (sha256 === undefined ? [] : [`${sha256}  ${name}`]))
    .join("\n");

const GROUP_ICONS: Readonly<Record<FileKind["group"], string>> = {
  Installers: "download",
  "Desktop app packages": "app-window",
  Archives: "package",
  Checks: "shield-check",
  "Other files": "list",
};

function releaseSection(release: SiteRelease, open: boolean): Html {
  const digests = sums(release);
  return html`<section class="release" aria-labelledby="${release.tag}">
<h2 id="${release.tag}">${icons("tag")}${release.version}${release.date === undefined ? "" : html` <time datetime="${release.date}">${release.date}</time>`}</h2>
<details${open ? html` open` : ""}>
<summary>${icons("list-checks")}What changed</summary>
<div class="prose">${release.notes.trim() === "" ? html`<p>No notes.</p>` : renderMarkdown(release.notes, NOTES).body}</div>
</details>
<details${open ? html` open` : ""}>
<summary>${icons("folder-down")}Files (${release.files.length})</summary>
${release.files.length === 0 ? html`<p>Its files are not attached yet.</p>` : ""}
${groupedFiles(release).map(
  ({ group, files }) => html`<h3>${icons(GROUP_ICONS[group])}${group}</h3>
<ul class="rows">
${files.map(
  ({
    label,
    marks,
    file,
  }) => html`<li><span>${icons(...marks)}${label}</span><a href="${file.url}">${file.name}</a><small>${sizeText(file.size)}</small></li>
`,
)}</ul>
`,
)}
${
  digests === ""
    ? ""
    : html`<details><summary>${icons("shield-check")}SHA-256 of each file</summary><pre tabindex="0"><code>${digests}</code></pre></details>`
}
</details>
<p>${icons("github")} <a href="${release.page}">This release on GitHub</a></p>
</section>
`;
}

/** Every release, newest first, with its notes and every file it ships. */
export function releasesPage(base: string, releases: readonly SiteRelease[]): string {
  const main = html`<div class="page">
<h1>Releases</h1>
<p class="lead">Every version, what changed in it, and every file it ships. New here? The <a href="${base}#download">download section</a> picks the right installer for you.</p>
${unsignedNote(base)}
<nav aria-label="Versions" class="versions">${releases.map(({ tag, version }) => html`<a href="#${tag}">${version}</a> `)}</nav>
${releases.length === 0 ? html`<p>There are no releases yet. Look on <a href="${RELEASES_URL}">GitHub</a>.</p>` : ""}
${releases.map((release, index) => releaseSection(release, index === 0))}</div>`;
  return pageHtml({
    base,
    title: "Releases",
    description:
      "Every Assessor Agent release, with its notes, installers, archives and checksums.",
    active: "releases",
    main,
  });
}

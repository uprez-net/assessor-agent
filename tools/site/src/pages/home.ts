import { type DownloadCard, downloadCards } from "#src/downloads.ts";
import { type Html, html } from "#src/html.ts";
import { icons } from "#src/icons.ts";
import { pageHtml, unsignedNote } from "#src/layout.ts";
import type { ImageSize } from "#src/markdown.ts";
import { fileOf, type SiteRelease, sizeText } from "#src/releases.ts";
import { RELEASES_URL } from "#src/site.ts";

export interface HomeInput {
  readonly base: string;
  /** The release the buttons offer; undefined before the first one. */
  readonly release: SiteRelease | undefined;
  /** The size of a picture in `docs/images`, by name. */
  readonly imageSize: (name: string) => ImageSize;
}

interface Point {
  readonly icon: string;
  readonly heading: string;
  readonly text: string;
  readonly image: string;
  readonly alt: string;
  readonly link: readonly [string, string];
}

const POINTS: readonly Point[] = [
  {
    icon: "message-circle-question-mark",
    heading: "Ask, and see where the answer came from",
    text: "Put a question in your own words. Each part of the answer names the file, page and lines it rests on. A quote that isn't in the source, word for word, is left out and you are told.",
    image: "ask-answer",
    alt: "An answer in two parts, each naming the file and lines it came from",
    link: ["docs/desktop/#how-ask-answers", "How Ask works"],
  },
  {
    icon: "clipboard-check",
    heading: "Review every control with its evidence beside it",
    text: "The model proposes an outcome and highlights the words behind it. You accept, edit or reject. Nothing counts until you do, and your reason is recorded.",
    image: "review-edit",
    alt: "The edit form: the assessor picks one of the seven outcomes, then writes the justification",
    link: ["docs/analysis-and-review/", "Mapping, gaps and review"],
  },
  {
    icon: "file-search",
    heading: "Find what the client left out",
    text: "Fixed rules build the evidence register, check dates and coverage, follow every cross-reference and draft the requests. They need no model and give the same result every time.",
    image: "analysis-gaps-result",
    alt: "The list of gaps the rules found in the evidence",
    link: [
      "docs/analysis-and-review/#gaps-what-is-missing-or-doesnt-add-up",
      "What the rules check",
    ],
  },
  {
    icon: "package-check",
    heading: "Hand over a report that can be checked",
    text: "Export the controls matrix and a report draft in ASD's layouts, then seal them into a signed pack. Anyone can check offline that nothing changed since.",
    image: "outputs-check",
    alt: "A sealed pack reported as intact",
    link: ["docs/outputs/", "Exports, seals and the audit log"],
  },
];

/** The three systems, as the front page names them under its button. */
const SYSTEMS = [
  ["windows", "windows", "Windows"],
  ["macos", "apple", "macOS"],
  ["linux", "linux", "Linux"],
] as const;

const card = (
  base: string,
  { os, name, mark, guide, note, downloads }: DownloadCard,
): Html => html`<section class="card ${os}" aria-labelledby="get-${os}">
<h3 id="get-${os}">${icons(mark)}${name}</h3>
<p>${note}</p>
<ul class="files">
${downloads.map(
  ({
    label,
    file,
    marks,
    fits,
  }) => html`<li><a class="${fits === undefined ? "file" : "file main"}" href="${file.url}"${
    fits === undefined
      ? ""
      : html` data-os="${os}" data-arch="${fits.arch}" data-says="${fits.says}"`
  }>${icons(...marks)}<span>${label}</span><small>.${file.name.split(".").at(-1)}, ${sizeText(file.size)}</small></a></li>
`,
)}</ul>
<p>${icons("book-open")} <a href="${base}${guide}">How to install on ${name}</a></p>
</section>
`;

function downloads(base: string, release: SiteRelease | undefined): Html {
  if (release === undefined) {
    return html`<p>No release has its installers attached yet. Look on the <a href="${RELEASES_URL}">releases page</a>.</p>`;
  }
  const checks = ["SHA256SUMS", "SHA256SUMS.minisig"].flatMap(
    (name) => fileOf(release, name) ?? [],
  );
  return html`<p class="lead">Version ${release.version}${release.date === undefined ? "" : `, released ${release.date}`}. <a href="${base}releases/#${release.tag}">What changed, and every other file</a></p>
${unsignedNote(base)}
<div class="cards">
${downloadCards(release).map((each) => card(base, each))}</div>
<p>To check a download, get ${checks.map((file, index) => html`${index === 0 ? "" : " and "}<a href="${file.url}">${file.name}</a>`)}. For a machine with no internet, or to run <code>aa</code> without an installer, use an <a href="${base}docs/offline-install/">archive</a>.</p>`;
}

/** The front page: what it is, the latest installers, what it does and where data goes. */
export function homePage({ base, release, imageSize }: HomeInput): string {
  const shot = (name: string, alt: string, lazy: boolean): Html => {
    const { width, height } = imageSize(name);
    return html`<a class="shot" href="${base}images/${name}.webp"><img src="${base}images/${name}.webp" alt="${alt}" width="${width}" height="${height}"${lazy ? html` loading="lazy"` : ""}></a>`;
  };
  const main = html`<section class="hero">
<div>
<h1>Assess against the ISM with <mark>every answer quoted from the evidence</mark></h1>
<p class="lead">Assessor Agent reads the documents a client hands over, lines them up with the ISM controls and drafts the matrix. It runs on your computer, encrypts everything it keeps, and leaves every outcome to you.</p>
<p class="actions"><a class="button" href="#download" data-download>${icons("download")}${release === undefined ? "Download" : `Download version ${release.version}`}</a> <a class="button quiet" href="${base}docs/getting-started/">${icons("rocket")}Get started</a></p>
<ul class="systems">${SYSTEMS.map(([os, mark, name]) => html`<li><a href="#get-${os}">${icons(mark)}${name}</a></li>`)}</ul>
<p class="fine">Free. The installers are not signed yet, so your device might not trust them. <a href="#download">See what to do</a>.</p>
</div>
${shot("review-proposal", "The review screen: a proposed outcome, with the quoted words highlighted in the client's file", false)}
</section>
<section id="download" class="band">
<h2>${icons("download")}Download</h2>
${downloads(base, release)}
</section>
<section>
<h2>What it does for you</h2>
<div class="points">
${POINTS.map(
  (point) => html`<article>
<div><h3>${icons(point.icon)}${point.heading}</h3>
<p>${point.text}</p>
<p><a href="${base}${point.link[0]}">${point.link[1]}</a></p></div>
${shot(point.image, point.alt, true)}
</article>
`,
)}</div>
<p class="fine">The pictures show the real app on made-up evidence for a fictional organisation. A scripted stand-in took the place of the AI model.</p>
</section>
<section class="band">
<h2>${icons("shield-check")}Where your data goes</h2>
<dl class="facts">
<div class="ok"><dt>${icons("hard-drive")}On your disk</dt><dd>Evidence, file names, search index, notes, decisions and the audit log are all encrypted. No setting turns that off.</dd></div>
<div><dt>${icons("server")}To your model server</dt><dd>The text a task needs goes to the model you chose, by default on your own computer or network.</dd></div>
<div class="care"><dt>${icons("cloud")}To a hosted AI service</dt><dd>Only for non-classified work, and only after you agree. It is refused for OFFICIAL: Sensitive and above.</dd></div>
<div class="ok"><dt>${icons("eye-off")}To us</dt><dd>Nothing. There is no account, no telemetry and no crash upload.</dd></div>
</dl>
<p><a href="${base}docs/security-notes/">Security notes for assessors</a> and the <a href="${base}docs/threat-model/">threat model</a> have the detail.</p>
</section>
<section>
<h2>Use it your way</h2>
<div class="pair">
<article><h3>${icons("app-window")}The desktop app</h3><p>A window with a screen for each part of the work, in light, dark and high contrast.</p>
${shot("evidence-library", "The evidence library in the desktop app", true)}
<p><a href="${base}docs/desktop/">Desktop guide, step by step</a></p></article>
<article><h3>${icons("terminal")}The terminal app</h3><p>The same engine from the keyboard, plus single commands with JSON output for scripts.</p>
${shot("tui-answer", "An answer with its sources in the terminal app", true)}
<p><a href="${base}docs/tui/">Terminal guide</a> and <a href="${base}docs/cli/">command reference</a></p></article>
</div>
</section>
<section class="band">
<h2>${icons("flag")}Early days</h2>
<p>Assessor Agent is in early releases and changes often. No local model is recommended yet, and the security owner's sign-off is still open. <a href="${base}docs/overview/#where-it-stands">Where it stands</a> lists what to know before you rely on it.</p>
</section>`;
  return pageHtml({
    base,
    description:
      "A local-first assistant for IRAP assessors: encrypts the client's evidence, maps it to ISM controls with checked quotes, finds the gaps and drafts the matrix.",
    main,
  });
}

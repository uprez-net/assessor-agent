# The website

The project's website is <https://uprez-net.github.io/assessor-agent/>. It has the latest installers, every
release with its files and notes, and this documentation as a searchable wiki. It is a set of plain pages:
it loads nothing from another site, sets no cookies and has no analytics.

## Where it comes from

| Part of the site | Comes from |
|---|---|
| Documentation pages | The Markdown files in this repository. [`docs/README.md`](README.md) is the menu: its headings are the groups and its links are the pages |
| Pictures | `docs/images/` |
| Releases and downloads | The repository's GitHub releases, read when the site is built |
| Platform icons | `tools/site/icons/brands`: the marks of Windows, macOS, Linux, five distributions and GitHub, copied unchanged from [Simple Icons](https://github.com/simple-icons/simple-icons) 12.4.0 (CC0). They are trademarks of their owners and only say which system or site is meant |
| Other icons | `tools/site/icons/lucide`: drawings from [Lucide](https://lucide.dev) 1.95.0 (ISC and MIT, licence beside them), the set the apps use |
| Everything else | [`tools/site`](../tools/site) |

A quote that starts with `[!NOTE]`, `[!TIP]`, `[!IMPORTANT]`, `[!WARNING]` or `[!CAUTION]` is shown as a
coloured note, on the site and on GitHub alike.

To add a page, write a Markdown file in `docs/` and add a line for it to `docs/README.md`. The build stops if
a page is not in the menu, or if a link, a heading or a picture it points to does not exist. The website
workflow builds the site for every pull request that touches documentation, so a mistake shows before it is
merged.

## Build it on your computer

```sh
gh api --paginate --slurp "repos/uprez-net/assessor-agent/releases?per_page=100" > dist/releases.json
bun run build:site --releases dist/releases.json --base /
```

The pages are written to `dist/site`. Serve that folder with any static file server to look at them. The tool
itself never uses the network: the releases are a file you give it.

`--base` is the path the site is served under. On GitHub Pages it is `/assessor-agent/`, which is the default.

## How it is published

[`.github/workflows/pages.yml`](../.github/workflows/pages.yml) builds and publishes the site:

- when `main` changes, which is when a release pull request merges;
- when the Release workflow finishes, because that is when a release's files are attached;
- when someone runs it by hand.

Before the first run, an owner sets **Settings**, **Pages**, **Build and deployment**, **Source** to **GitHub
Actions**. The workflow needs no secret. A pull request only builds the site; it never publishes it.

## Taking new pictures

The pictures show the real app on the synthetic evidence pack (`packages/eval/fixtures/pack`), never a client's
data. They were taken at 1280 by 820, at twice the density, and saved as WebP 1,600 wide. Before you add one,
check that it shows no name, path or address of yours.

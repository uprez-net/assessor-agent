# 0017: The website on GitHub Pages

- **Status:** proposed. The product owner asked for the site on 1 January 2027; the choices below are the ones made for it.
- **Security gate:** no. Nothing here is part of `aa` or reaches an engagement.

## Context

Installers were only on GitHub's releases page, which lists about thirty files a release and does not say which one a person needs. The guides were Markdown files in the repository, with no order and no search.

## Options weighed

1. **A documentation generator** (such as Docusaurus, VitePress or MkDocs). Ready-made, but it adds a large set of packages, which [`AGENTS.md`](../../AGENTS.md) does not allow without approval. Rejected.
2. **A page that asks GitHub's API for the releases when it is opened.** Always current, but every visitor's browser would call another site, and GitHub limits such calls by address. Rejected.
3. **A small generator of our own** in `tools/site`, using Bun's built-in Markdown renderer, with the releases read when the site is built. Chosen.

## Decision

- The site is built from the files in `docs/`, so there is one copy of every guide. `docs/README.md` is its menu.
- The build stops on a broken link, heading or picture, and on a page missing from the menu.
- The generator uses no network. The workflow gives it the releases as a file, and it accepts only files served from this project's releases.
- A page loads nothing from another site, and its content security policy says so. Release notes are rendered with raw HTML shown as text.
- Every place that offers an installer says that it is not signed and that a device might not trust it. Change `unsignedNote` in `tools/site/src/layout.ts`, the front page's line and the install guides once installers are signed.
- The marks of the operating systems come from Simple Icons (CC0), kept in the repository.

## Consequences

- The site is as new as its last build. It is built again when `main` changes and when a release's files are attached.
- A release edited by hand on GitHub shows on the site only after the next build, which anyone with write access can start.
- An owner has to turn GitHub Pages on once ([The website](../website.md)).

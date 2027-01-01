import { HOMEPAGE } from "@aa/core";

/** Where the site is published; links to it from the docs become links inside the build. */
export const SITE_URL = "https://uprez-net.github.io/assessor-agent/";
/** The path GitHub Pages serves the project's site under. */
export const DEFAULT_BASE = "/assessor-agent/";

/** The page of a repository file on GitHub, on the branch releases are made from. */
export const sourceUrl = (path: string, folder = false): string =>
  `${HOMEPAGE}/${folder ? "tree" : "blob"}/main/${path}`;

export const RELEASES_URL = `${HOMEPAGE}/releases`;
export const ISSUES_URL = `${HOMEPAGE}/issues`;

/** A problem in the site's own inputs, such as a broken link: said plainly, with no stack. */
export class SiteError extends Error {}

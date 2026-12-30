import { aaError } from "@aa/core";
import { type GetProblems, type GuardedGet, guardedGet, USER_AGENT } from "#src/guarded-get.ts";

/**
 * Where `aa update` may reach (decision 0014): the project's releases on GitHub's API, their
 * files, and the one host GitHub sends a file's download on to. Nothing else, and only `https`.
 */
export interface GithubSites {
  /** The base URL of the repository's API, with a trailing `/`. */
  readonly api: string;
  /** The base URL of the releases' files, with a trailing `/`. */
  readonly files: string;
  /** The origin a file's download is redirected to. */
  readonly storage: string;
}

export const GITHUB: GithubSites = {
  api: "https://api.github.com/repos/uprez-net/assessor-agent/",
  files: "https://github.com/uprez-net/assessor-agent/releases/download/",
  storage: "https://release-assets.githubusercontent.com",
};

const LIMITED = aaError(
  "INTERNAL_UPDATE_FAILED",
  "GitHub is limiting requests from this network; try again in an hour",
);
const NOT_SERVED = aaError("INTERNAL_UPDATE_FAILED", "GitHub did not serve the release");

const PROBLEMS: GetProblems = {
  unreachable: aaError(
    "INTERNAL_UPDATE_FAILED",
    "GitHub could not be reached; check the internet connection and try again",
  ),
  elsewhere: aaError(
    "SECURITY_UPDATE_REFUSED",
    "GitHub sent the download to an unexpected address",
  ),
  tooLarge: aaError("SECURITY_UPDATE_REFUSED", "GitHub sent more data than is allowed"),
  cancelled: aaError("USER_CANCELLED", "The update was stopped; nothing was changed"),
  status: (status) => (status === 403 || status === 429 ? LIMITED : NOT_SERVED),
};

const HEADERS = { accept: "*/*", ...USER_AGENT } as const;

/** One GET for `aa update`: no key, no cookie and nothing about the engagement or the machine. */
export const releaseGet = (get: Omit<GuardedGet, "headers" | "secretHeaders">) =>
  guardedGet({ ...get, headers: HEADERS }, PROBLEMS);

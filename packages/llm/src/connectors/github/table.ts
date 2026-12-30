import { aaError, MiB } from "@aa/core";
import type { ConnectorTable } from "#src/connectors/calls.ts";

/** The largest document taken from a repository. */
export const MAX_DOCUMENT_BYTES = 10 * MiB;

/** The one host the GitHub connector contacts. */
export const GITHUB_HOST = "api.github.com";

export const EMPTY_REPOSITORY = aaError("USER_NOT_FOUND", "The repository has no commits yet");

/** Every call the GitHub connector may make (decision 0015): reads only, on GitHub's API host. */
export const GITHUB_CALLS = {
  provider: "GitHub",
  origin: `https://${GITHUB_HOST}`,
  headers: { accept: "application/vnd.github+json", "x-github-api-version": "2022-11-28" },
  calls: {
    /** Whose key it is, and, for a classic token, what it may do. */
    account: { path: "/user", maxBytes: MiB },
    repositories: {
      path: "/user/repos",
      query: ["per_page", "page", "sort"],
      maxBytes: 16 * MiB,
    },
    repository: { path: "/repos/{owner}/{repo}", maxBytes: MiB },
    /** The newest commit of a branch. */
    commits: {
      path: "/repos/{owner}/{repo}/commits",
      query: ["sha", "per_page"],
      maxBytes: MiB,
      statuses: { 409: EMPTY_REPOSITORY },
    },
    /** The names and sizes of every file at a commit. */
    tree: {
      path: "/repos/{owner}/{repo}/git/trees/{tree}",
      query: ["recursive"],
      maxBytes: 32 * MiB,
    },
    /** One file's bytes, in base64. */
    blob: { path: "/repos/{owner}/{repo}/git/blobs/{blob}", maxBytes: 2 * MAX_DOCUMENT_BYTES },
  },
} as const satisfies ConnectorTable;

import { aaError, err, ok, type Result } from "@aa/core";
import type { GithubReader, GithubReaderOptions, RepositoryFile } from "@aa/llm";
import { RepositoryName } from "@aa/llm";

/** Synthetic: no real key (guardrail 10). */
export const GITHUB_KEY = "github_pat_SYNTHETIC0123456789";
export const REPOSITORY = "synthetic/widgets";
export const COMMIT = "a".repeat(40);

const encode = (text: string) => new TextEncoder().encode(text);

export interface FakeGithub {
  /** What `deps.github` is replaced with. */
  readonly github: (options: GithubReaderOptions) => GithubReader;
  /** Each call made, and the key it was made with. */
  readonly calls: string[];
  /** Keys that GitHub no longer takes. */
  readonly revoked: Set<string>;
  /** The account each key belongs to, when it is not the usual one. */
  readonly accounts: Map<string, string>;
  /** Paths after whose read GitHub no longer takes the key. */
  readonly lastBeforeRevoked: Set<string>;
  /** Paths GitHub says it does not have. */
  readonly missing: Set<string>;
  /** Paths after whose read the key no longer reaches the repository. */
  readonly lastBeforeLost: Set<string>;
  /** Paths whose read fails as if GitHub went away. */
  readonly failing: Set<string>;
}

/** GitHub with one repository holding `documents`, by path. */
export function fakeGithub(documents: Readonly<Record<string, string>>): FakeGithub {
  const calls: string[] = [];
  const revoked = new Set<string>();
  const failing = new Set<string>();
  const accounts = new Map<string, string>();
  const lastBeforeRevoked = new Set<string>();
  const missing = new Set<string>();
  const lastBeforeLost = new Set<string>();
  let lost = false;
  const notFound = err(aaError("USER_NOT_FOUND", "GitHub has no such item"));
  const files = Object.entries(documents).map(
    ([path, text], n): RepositoryFile => ({
      path,
      blob: String(n).padStart(40, "0"),
      sizeBytes: encode(text).byteLength,
    }),
  );
  const github = ({ key }: GithubReaderOptions): GithubReader => {
    const answer = async <T>(call: string, value: T): Promise<Result<T>> => {
      calls.push(call);
      return revoked.has(key.reveal())
        ? err(aaError("USER_KEY_REFUSED", "GitHub did not accept the key"))
        : ok(value);
    };
    return {
      account: () => answer("account", accounts.get(key.reveal()) ?? "synthetic-user"),
      repositories: () =>
        answer("repositories", [{ name: RepositoryName.parse(REPOSITORY), private: true }]),
      snapshot: () =>
        answer("snapshot", { branch: "main", commit: COMMIT, files, truncated: false }),
      reach: async () => (lost ? notFound : answer("reach", undefined)),
      document: async (_name, { path }) => {
        if (lost || missing.has(path)) return notFound;
        if (failing.has(path)) {
          return err(aaError("INTERNAL_CONNECTOR_FAILED", "GitHub could not be reached"));
        }
        const read = await answer(`document ${path}`, encode(documents[path] ?? ""));
        if (lastBeforeRevoked.has(path)) revoked.add(key.reveal());
        lost ||= lastBeforeLost.has(path);
        return read;
      },
    };
  };
  return { github, calls, revoked, failing, accounts, lastBeforeRevoked, missing, lastBeforeLost };
}

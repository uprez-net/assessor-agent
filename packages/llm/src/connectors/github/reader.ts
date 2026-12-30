import { type ApiKey, aaError, err, ok, type Result } from "@aa/core";
import { z } from "zod";
import type { CallValues } from "#src/connectors/calls.ts";
import {
  EMPTY_REPOSITORY,
  GITHUB_CALLS,
  MAX_DOCUMENT_BYTES,
} from "#src/connectors/github/table.ts";
import { bearer, type ConnectorReply, connectorGet } from "#src/connectors/request.ts";

const PER_PAGE = 100;
/** The most pages of repositories listed; a name can be typed for one past them. */
const MAX_PAGES = 5;

/** `owner/name`, as GitHub allows them. */
export const RepositoryName = z
  .string()
  .regex(/^[A-Za-z0-9][A-Za-z0-9-_]{0,38}\/(?!\.{1,2}$)[\w.-]{1,100}$/)
  .brand<"RepositoryName">();
export type RepositoryName = z.infer<typeof RepositoryName>;

export interface GithubRepository {
  readonly name: RepositoryName;
  readonly private: boolean;
}

/** One file of a repository at a commit. */
export interface RepositoryFile {
  readonly path: string;
  readonly blob: string;
  readonly sizeBytes: number;
}

/** A repository at its default branch's newest commit. */
export interface RepositorySnapshot {
  readonly branch: string;
  readonly commit: string;
  readonly files: readonly RepositoryFile[];
  /** True when GitHub left files out because there are too many. */
  readonly truncated: boolean;
}

/** What the import reads from GitHub: nothing here changes anything there. */
export interface GithubReader {
  /** The key's own account; a classic token that can also write is refused. */
  account(): Promise<Result<string>>;
  /** The repositories the key reaches, last changed first. */
  repositories(): Promise<Result<readonly GithubRepository[]>>;
  snapshot(name: RepositoryName): Promise<Result<RepositorySnapshot>>;
  /** Ok when the key still reaches the repository. */
  reach(name: RepositoryName): Promise<Result<void>>;
  document(name: RepositoryName, file: RepositoryFile): Promise<Result<Uint8Array>>;
}

export interface GithubReaderOptions {
  readonly key: ApiKey;
  readonly signal?: AbortSignal | undefined;
}

const UNREADABLE = aaError("INTERNAL_CONNECTOR_FAILED", "GitHub's answer could not be read");
const TOO_LARGE = aaError("SECURITY_LIMIT_EXCEEDED", "The document is larger than the limit");
const CAN_WRITE = aaError(
  "USER_KEY_REFUSED",
  "This classic GitHub token can also change things. Use a fine-grained token with read-only access to Contents instead",
);

/** A classic token's scopes that only read; a fine-grained token's rights are not in its replies. */
const readsOnly = (scope: string) => scope.startsWith("read:") || scope === "user:email";

const Sha = z.string().regex(/^[0-9a-f]{40,64}$/);
const Account = z.object({ login: z.string().min(1).max(100) });
const Repositories = z.array(z.object({ full_name: z.string(), private: z.boolean() }));
const Repository = z.object({ default_branch: z.string().min(1).max(500) });
const Commits = z.array(z.object({ sha: Sha, commit: z.object({ tree: z.object({ sha: Sha }) }) }));
const Tree = z.object({
  truncated: z.boolean(),
  tree: z.array(
    z.object({
      path: z.string().min(1),
      mode: z.string(),
      type: z.string(),
      sha: Sha,
      size: z.int().nonnegative().optional(),
    }),
  ),
});
const Blob = z.object({ encoding: z.literal("base64"), content: z.string() });

/** Regular files; a link or a submodule names something else, so it is not read. */
const FILE_MODES: ReadonlySet<string> = new Set(["100644", "100755"]);

function parsed<S extends z.ZodType>(schema: S, reply: ConnectorReply): Result<z.infer<S>> {
  try {
    const found = schema.safeParse(JSON.parse(new TextDecoder().decode(reply.bytes)));
    return found.success ? ok(found.data) : err(UNREADABLE);
  } catch {
    return err(UNREADABLE);
  }
}

const LFS_POINTER = new TextEncoder().encode("version https://git-lfs.github.com/spec/v1");

/** True when a repository holds only a pointer to the document, whose own bytes are in Git LFS. */
export const isLfsPointer = (bytes: Uint8Array): boolean =>
  LFS_POINTER.every((byte, index) => bytes[index] === byte);

/** Reads GitHub with `key`, through the calls of `GITHUB_CALLS` and no others. */
export function githubReader({ key, signal }: GithubReaderOptions): GithubReader {
  const send = (call: keyof typeof GITHUB_CALLS.calls, values: CallValues) =>
    connectorGet<keyof typeof GITHUB_CALLS.calls>(GITHUB_CALLS, {
      call,
      values,
      authorise: bearer(key),
      signal,
    });
  const get = async <S extends z.ZodType>(
    schema: S,
    call: keyof typeof GITHUB_CALLS.calls,
    values: CallValues,
  ): Promise<Result<z.infer<S>>> => {
    const reply = await send(call, values);
    return reply.ok ? parsed(schema, reply.value) : reply;
  };
  const partsOf = (name: RepositoryName) => {
    const [owner = "", repo = ""] = name.split("/");
    return { owner, repo };
  };
  return {
    async account() {
      const reply = await send("account", {});
      if (!reply.ok) return reply;
      const scopes = (reply.value.headers.get("x-oauth-scopes") ?? "").split(",");
      const named = scopes.map((scope) => scope.trim()).filter((scope) => scope !== "");
      if (!named.every(readsOnly)) return err(CAN_WRITE);
      const account = parsed(Account, reply.value);
      return account.ok ? ok(account.value.login) : account;
    },
    async repositories() {
      const found: GithubRepository[] = [];
      for (let page = 1; page <= MAX_PAGES; page += 1) {
        const values = { per_page: String(PER_PAGE), page: String(page), sort: "pushed" };
        const listed = await get(Repositories, "repositories", values);
        if (!listed.ok) return listed;
        for (const { full_name, private: isPrivate } of listed.value) {
          const name = RepositoryName.safeParse(full_name);
          if (name.success) found.push({ name: name.data, private: isPrivate });
        }
        if (listed.value.length < PER_PAGE) break;
      }
      return ok(found);
    },
    async snapshot(name) {
      const parts = partsOf(name);
      const repository = await get(Repository, "repository", parts);
      if (!repository.ok) return repository;
      const branch = repository.value.default_branch;
      const commits = await get(Commits, "commits", { ...parts, sha: branch, per_page: "1" });
      if (!commits.ok) return commits;
      const newest = commits.value[0];
      if (newest === undefined) return err(EMPTY_REPOSITORY);
      const tree = newest.commit.tree.sha;
      const listed = await get(Tree, "tree", { ...parts, tree, recursive: "1" });
      if (!listed.ok) return listed;
      const files = listed.value.tree.flatMap(({ path, mode, type, sha, size }) =>
        type === "blob" && FILE_MODES.has(mode) ? [{ path, blob: sha, sizeBytes: size ?? 0 }] : [],
      );
      return ok({ branch, commit: newest.sha, files, truncated: listed.value.truncated });
    },
    async reach(name) {
      const repository = await get(Repository, "repository", partsOf(name));
      return repository.ok ? ok(undefined) : repository;
    },
    async document(name, { blob, sizeBytes }) {
      if (sizeBytes > MAX_DOCUMENT_BYTES) return err(TOO_LARGE);
      const reply = await get(Blob, "blob", { ...partsOf(name), blob });
      if (!reply.ok) return reply;
      try {
        return ok(Uint8Array.fromBase64(reply.value.content));
      } catch {
        return err(UNREADABLE);
      }
    },
  };
}

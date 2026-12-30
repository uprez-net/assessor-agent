import { describe, expect, onTestFinished, test } from "bun:test";
import { githubReader, isLfsPointer, RepositoryName } from "#src/connectors/github/reader.ts";
import { MAX_DOCUMENT_BYTES } from "#src/connectors/github/table.ts";
import { PLANTED_KEY, plantedKey } from "../../client-fixture.ts";
import { routeHostedTo } from "../../hosted-route.ts";

/** Recorded in shape, synthetic in content: no live account is ever asked (Amendment A8). */
const NAME = RepositoryName.parse("synthetic/widgets");
const COMMIT = "a".repeat(40);
const TREE = "b".repeat(40);
const BLOB = "c".repeat(40);
const file = (path: string, extra: object = {}) => ({
  path,
  mode: "100644",
  type: "blob",
  sha: BLOB,
  size: 5,
  url: "ignored",
  ...extra,
});

type Replies = Record<string, (url: URL) => Response>;
const REPLIES: Replies = {
  "/user": () => Response.json({ login: "synthetic-user", email: "ignored@example.test" }),
  "/user/repos": () => Response.json([{ full_name: "synthetic/widgets", private: true }]),
  "/repos/synthetic/widgets": () => Response.json({ default_branch: "main" }),
  "/repos/synthetic/widgets/commits": () =>
    Response.json([{ sha: COMMIT, commit: { tree: { sha: TREE } } }]),
  [`/repos/synthetic/widgets/git/trees/${TREE}`]: () =>
    Response.json({
      truncated: false,
      tree: [
        file("README.md"),
        file("docs", { type: "tree", mode: "040000", size: undefined }),
        file("link.md", { mode: "120000" }),
        file("module", { type: "commit", mode: "160000", size: undefined }),
        file("run.sh", { mode: "100755" }),
      ],
    }),
  [`/repos/synthetic/widgets/git/blobs/${BLOB}`]: () =>
    Response.json({ encoding: "base64", content: "aGVs\nbG8=\n" }),
};

/** GitHub, played on 127.0.0.1, with some replies replaced. */
function github(replaced: Replies = {}) {
  const methods = new Set<string>();
  const keys = new Set<string | null>();
  const server = Bun.serve({
    hostname: "127.0.0.1",
    port: 0,
    fetch(request) {
      methods.add(request.method);
      keys.add(request.headers.get("authorization"));
      const url = new URL(request.url);
      return (
        { ...REPLIES, ...replaced }[url.pathname] ?? (() => new Response("", { status: 404 }))
      )(url);
    },
  });
  onTestFinished(() => server.stop(true));
  const { asked } = routeHostedTo({ baseUrl: `http://127.0.0.1:${server.port}` });
  return { reader: githubReader({ key: plantedKey() }), asked, methods, keys };
}
const codeOf = (result: { ok: boolean; error?: { code: string } }) => result.error?.code;

describe("the GitHub reader", () => {
  test("lists a repository at its newest commit, and only its regular files", async () => {
    const { reader, asked, methods, keys } = github();
    expect(await reader.account()).toEqual({ ok: true, value: "synthetic-user" });
    expect(await reader.repositories()).toEqual({
      ok: true,
      value: [{ name: NAME, private: true }],
    });
    const snapshot = await reader.snapshot(NAME);
    expect(snapshot).toMatchObject({
      ok: true,
      value: { branch: "main", commit: COMMIT, truncated: false },
    });
    expect(snapshot.ok && snapshot.value.files.map(({ path }) => path)).toEqual([
      "README.md",
      "run.sh",
    ]);
    // Reads only, on the one host, with the key only in its header.
    expect([...methods]).toEqual(["GET"]);
    expect([...keys]).toEqual([`Bearer ${PLANTED_KEY}`]);
    for (const url of asked) {
      expect(new URL(url).host).toBe("api.github.com");
      expect(url).not.toContain(PLANTED_KEY);
    }
  });

  test("reads a document's bytes, and asks for none over the limit", async () => {
    const { reader, asked } = github();
    const read = await reader.document(NAME, { path: "a.md", blob: BLOB, sizeBytes: 5 });
    expect(read.ok && new TextDecoder().decode(read.value)).toBe("hello");
    const before = asked.length;
    const large = { path: "a.pdf", blob: BLOB, sizeBytes: MAX_DOCUMENT_BYTES + 1 };
    expect(codeOf(await reader.document(NAME, large))).toBe("SECURITY_LIMIT_EXCEEDED");
    expect(asked).toHaveLength(before);
  });

  test.each([
    ["repo", "USER_KEY_REFUSED"],
    ["read:org, public_repo", "USER_KEY_REFUSED"],
    ["read:org, user:email", undefined],
    ["", undefined],
  ])("a classic token with the scopes %p gives %p", async (scopes, code) => {
    const { reader } = github({
      "/user": () =>
        Response.json({ login: "synthetic-user" }, { headers: { "x-oauth-scopes": scopes } }),
    });
    expect(codeOf(await reader.account())).toBe(code);
  });

  test("tells whether the key still reaches a repository", async () => {
    expect((await github({}).reader.reach(NAME)).ok).toBe(true);
    const gone = { "/repos/synthetic/widgets": () => new Response("", { status: 404 }) };
    expect(codeOf(await github(gone).reader.reach(NAME))).toBe("USER_NOT_FOUND");
  });

  test("tells a Git LFS pointer from the document itself", () => {
    const pointer = `version https://git-lfs.github.com/spec/v1\noid sha256:${"0".repeat(64)}\nsize 9\n`;
    expect(isLfsPointer(new TextEncoder().encode(pointer))).toBe(true);
    for (const text of ["", "version", "# About https://git-lfs.github.com/spec/v1"])
      expect(isLfsPointer(new TextEncoder().encode(text))).toBe(false);
  });

  test("pages through the repositories and stops at the last or the fifth page", async () => {
    const full = (page: string | null) =>
      Array.from({ length: 100 }, (_, n) => ({ full_name: `o/r-${page}-${n}`, private: false }));
    const pages = (last: number) => (url: URL) => {
      const page = url.searchParams.get("page");
      return Response.json(Number(page) > last ? [] : full(page));
    };
    const two = await github({ "/user/repos": pages(2) }).reader.repositories();
    expect(two.ok && two.value).toHaveLength(200);
    const { reader, asked } = github({ "/user/repos": pages(99) });
    const many = await reader.repositories();
    expect(many.ok && many.value).toHaveLength(500);
    expect(asked).toHaveLength(5);
  });

  test.each<[string, Replies, string]>([
    [
      "not JSON",
      { "/repos/synthetic/widgets": () => new Response("<html>") },
      "INTERNAL_CONNECTOR_FAILED",
    ],
    [
      "not what was asked for",
      { "/repos/synthetic/widgets": () => Response.json({}) },
      "INTERNAL_CONNECTOR_FAILED",
    ],
    [
      "no commits",
      { "/repos/synthetic/widgets/commits": () => Response.json([]) },
      "USER_NOT_FOUND",
    ],
    [
      "no commits, as GitHub says it",
      { "/repos/synthetic/widgets/commits": () => new Response("{}", { status: 409 }) },
      "USER_NOT_FOUND",
    ],
    [
      "gone",
      { "/repos/synthetic/widgets": () => new Response("", { status: 404 }) },
      "USER_NOT_FOUND",
    ],
  ])("a repository whose reply is %s is an error", async (_what, replaced, code) => {
    expect(codeOf(await github(replaced).reader.snapshot(NAME))).toBe(code);
  });

  test.each(["widgets", "a/b/c", "../x", "a/..", "a/.", "a b/c", "a/b?x", ""])(
    "%p is not a repository's name",
    (name) => expect(RepositoryName.safeParse(name).success).toBe(false),
  );
});

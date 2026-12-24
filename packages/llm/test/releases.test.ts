import { afterEach, describe, expect, test } from "bun:test";
import { MAX_LISTED_RELEASES } from "@aa/core";
import { GITHUB, type GithubSites } from "#src/releases/fetch.ts";
import { githubReleases, releasesOf } from "#src/releases/github.ts";

/** GitHub played by two servers on 127.0.0.1: the site, and the storage its downloads go to. */
const servers: Bun.Server<undefined>[] = [];
const serve = (fetch: (request: Request) => Response | Promise<Response>) => {
  const server = Bun.serve({ hostname: "127.0.0.1", port: 0, fetch });
  servers.push(server);
  return `http://127.0.0.1:${server.port}`;
};
afterEach(async () => {
  await Promise.all(servers.splice(0).map((server) => server.stop(true)));
});

const sitesOf = (site: string, storage = site): GithubSites => ({
  api: `${site}/repos/x/`,
  files: `${site}/download/`,
  storage,
});

const listed = (tag: string, extra: object = {}) => ({
  tag_name: tag,
  draft: false,
  prerelease: false,
  published_at: "2026-12-01T00:00:00Z",
  body: "### Fixed\r\n\r\n- One thing\r\n",
  assets: [
    { name: "SHA256SUMS", size: 10, state: "uploaded" },
    { name: "half", size: 5, state: "starter" },
  ],
  ...extra,
});

async function download(sites: GithubSites, maxBytes = 1_000, signal?: AbortSignal, ms?: number) {
  const chunks: Uint8Array[] = [];
  const result = await githubReleases(sites, ms).download({
    version: "1.2.3",
    file: "SHA256SUMS",
    maxBytes,
    signal,
    write: (chunk) => void chunks.push(Uint8Array.from(chunk)),
  });
  return { result, text: Buffer.concat(chunks).toString() };
}
const codeOf = async (run: ReturnType<typeof download>) => {
  const { result } = await run;
  return result.ok ? "ok" : result.error.code;
};

describe("the project's releases on GitHub (decision 0014)", () => {
  test("only this project's own https addresses are built in", () => {
    expect(GITHUB).toEqual({
      api: "https://api.github.com/repos/uprez-net/assessor-agent/",
      files: "https://github.com/uprez-net/assessor-agent/releases/download/",
      storage: "https://release-assets.githubusercontent.com",
    });
  });

  test("lists releases newest first, and says nothing about this computer", async () => {
    const seen: Record<string, string>[] = [];
    const site = serve((request) => {
      seen.push(Object.fromEntries(request.headers));
      return Response.json([listed("v0.9.0"), listed("v0.10.0")]);
    });
    const result = await githubReleases(sitesOf(site)).list();
    if (!result.ok) throw new Error(result.error.message);
    expect(result.value.map((release) => release.version)).toEqual(["0.10.0", "0.9.0"]);
    expect(result.value[0]?.notes).toBe("### Fixed\n\n- One thing");
    expect([...(result.value[0]?.files ?? [])]).toEqual([["SHA256SUMS", 10]]);
    const headers = seen[0] ?? {};
    expect(headers["user-agent"]).toBe("assessor-agent");
    const allowed = ["accept", "accept-encoding", "connection", "host", "user-agent"];
    expect(Object.keys(headers).filter((name) => !allowed.includes(name))).toEqual([]);
  });

  test("drafts, pre-releases and odd tags are left out; unsafe characters in notes are blanked", () => {
    const result = releasesOf(
      JSON.stringify([
        listed("v1.0.0", { draft: true }),
        listed("v1.0.1", { prerelease: true }),
        listed("v1.0.2-rc.1"),
        listed("nightly"),
        listed("v1.0.3", { body: "a\u001b[2Jb‮c", published_at: null }),
      ]),
    );
    if (!result.ok) throw new Error(result.error.message);
    expect(result.value).toEqual([
      { version: "1.0.3", notes: "a [2Jb c", files: new Map([["SHA256SUMS", 10]]) },
    ]);
  });

  test("a full list with no finished release is an error, not 'no newer version'", () => {
    const page = (count: number, extra: object = { prerelease: true }) =>
      Array.from({ length: count }, (_, index) => listed(`v1.0.${index}`, extra));
    const full = releasesOf(JSON.stringify(page(MAX_LISTED_RELEASES)));
    expect(full.ok ? "ok" : full.error.message).toContain("releases page");
    expect(releasesOf(JSON.stringify(page(MAX_LISTED_RELEASES - 1)))).toEqual({
      ok: true,
      value: [],
    });
    const one = [...page(MAX_LISTED_RELEASES - 1), listed("v0.9.0")];
    expect(releasesOf(JSON.stringify(one)).ok).toBe(true);
  });

  test("an answer that is not a list of releases is an error", () => {
    for (const text of ["", "{", "{}", '[{"tag_name":1}]']) expect(releasesOf(text).ok).toBe(false);
  });

  test("a download follows the one redirect to GitHub's storage", async () => {
    const storage = serve((request) => new Response(new URL(request.url).pathname));
    const site = serve(() => Response.redirect(`${storage}/blob`, 302));
    const { result, text } = await download(sitesOf(site, storage));
    expect(result.ok).toBe(true);
    expect(text).toBe("/blob");
  });

  test("a redirect anywhere else, or a second one, is refused and never followed", async () => {
    let reached = 0;
    const elsewhere = serve(() => {
      reached += 1;
      return new Response("x");
    });
    const site = serve(() => Response.redirect(`${elsewhere}/x`, 302));
    expect(await codeOf(download(sitesOf(site)))).toBe("SECURITY_UPDATE_REFUSED");
    const storage: string = serve(() => Response.redirect(`${elsewhere}/x`, 302));
    const other = serve(() => Response.redirect(`${storage}/x`, 302));
    expect(await codeOf(download(sitesOf(other, storage)))).toBe("SECURITY_UPDATE_REFUSED");
    const list = await githubReleases(sitesOf(site, elsewhere)).list();
    expect(list.ok ? "ok" : list.error.code).toBe("SECURITY_UPDATE_REFUSED");
    expect(reached).toBe(0);
  });

  test("a file longer than allowed is cut off", async () => {
    const site = serve(() => new Response("x".repeat(100)));
    expect(await codeOf(download(sitesOf(site), 99))).toBe("SECURITY_UPDATE_REFUSED");
    expect(await codeOf(download(sitesOf(site), 100))).toBe("ok");
  });

  test("rate limits, missing files, silence and no network are plain errors", async () => {
    const answers = [403, 429, 404, 500];
    const site = serve(() => new Response("", { status: answers.shift() ?? 500 }));
    const messages = [];
    for (let index = 0; index < 4; index += 1) {
      const { result } = await download(sitesOf(site));
      messages.push(result.ok ? "ok" : result.error.message);
    }
    expect(messages[0]).toContain("limiting requests");
    expect(messages[1]).toContain("limiting requests");
    expect(messages[2]).toContain("did not serve");
    expect(messages[3]).toContain("did not serve");
    const silent = serve(() => new Promise<Response>(() => undefined));
    expect(await codeOf(download(sitesOf(silent), 10, undefined, 50))).toBe(
      "INTERNAL_UPDATE_FAILED",
    );
    expect(await codeOf(download(sitesOf("http://127.0.0.1:1")))).toBe("INTERNAL_UPDATE_FAILED");
  });

  test("each answer has the whole silence limit: a slow redirect takes none of the next's", async () => {
    const storage = serve(async () => {
      await Bun.sleep(300);
      return new Response("x");
    });
    const site = serve(async () => {
      await Bun.sleep(300);
      return Response.redirect(`${storage}/x`, 302);
    });
    expect(await codeOf(download(sitesOf(site, storage), 10, undefined, 500))).toBe("ok");
  });

  test("a cancel stops it, and says so", async () => {
    const silent = serve(() => new Promise<Response>(() => undefined));
    const stop = new AbortController();
    const running = codeOf(download(sitesOf(silent), 10, stop.signal));
    stop.abort();
    expect(await running).toBe("USER_CANCELLED");
  });
});

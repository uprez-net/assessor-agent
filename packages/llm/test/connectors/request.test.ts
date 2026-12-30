import { describe, expect, onTestFinished, test } from "bun:test";
import fc from "fast-check";
import { type CallValues, type ConnectorTable, callRequest } from "#src/connectors/calls.ts";
import { bearer, connectorGet } from "#src/connectors/request.ts";
import { PLANTED_KEY, plantedKey } from "../client-fixture.ts";
import { routeHostedTo } from "../hosted-route.ts";

/** A made-up provider: the real tables come with their own connectors. */
const TABLE = {
  provider: "Example",
  origin: "https://api.example.test",
  headers: { accept: "application/json", "x-api-version": "1" },
  calls: {
    file: { path: "/repos/{owner}/{repo}/files/{path}", query: ["ref"], maxBytes: 100 },
    me: { path: "/me", maxBytes: 100 },
    list: {
      path: "/list",
      fixedQuery: { version: "1" },
      headers: { "x-operation": "List" },
      post: { values: ["after"] },
      maxBytes: 100,
    },
    form: {
      path: "/",
      post: { form: true, fixed: { Action: "List" }, values: ["Marker"] },
      maxBytes: 100,
    },
  },
} as const satisfies ConnectorTable;

/** Plays the provider on 127.0.0.1 and returns the addresses asked for. */
function provider(fetch: (request: Request) => Response | Promise<Response>): string[] {
  const server = Bun.serve({ hostname: "127.0.0.1", port: 0, fetch });
  onTestFinished(() => server.stop(true));
  return routeHostedTo({ baseUrl: `http://127.0.0.1:${server.port}` }).asked;
}

const FILE = { owner: "o", repo: "r", path: "docs/a b.md", ref: "main" };
const get = (extra: { signal?: AbortSignal; silenceMs?: number } = {}) =>
  connectorGet(TABLE, { call: "file", values: FILE, authorise: bearer(plantedKey()), ...extra });
const errorOf = async (run: ReturnType<typeof get>) => {
  const result = await run;
  if (result.ok) throw new Error("expected a refusal");
  return result.error;
};

describe("the address of a connector's call", () => {
  test("is built from the table, with every value encoded", () => {
    expect(callRequest(TABLE, "file", FILE)).toEqual({
      ok: true,
      value: {
        method: "GET",
        url: "https://api.example.test/repos/o/r/files/docs%2Fa%20b.md?ref=main",
        headers: TABLE.headers,
      },
    });
    expect(callRequest(TABLE, "list", { after: 2 })).toEqual({
      ok: true,
      value: {
        method: "POST",
        url: "https://api.example.test/list?version=1",
        headers: { ...TABLE.headers, "content-type": "application/json", "x-operation": "List" },
        body: JSON.stringify({ after: 2 }),
      },
    });
    const form = callRequest(TABLE, "form", { Marker: "a&b=c", Action: "Delete" });
    expect(form.ok ? "ok" : form.error.code).toBe("SECURITY_CONNECTOR_REFUSED");
    const allowed = callRequest(TABLE, "form", { Marker: "a&b=c" });
    expect(allowed.ok && allowed.value.body).toBe("Marker=a%26b%3Dc&Action=List");
  });

  test("never leaves its own path or host, whatever the values are", () => {
    const value = fc.oneof(
      fc.string({ unit: "binary" }),
      fc.constantFrom(".", "..", "%2e%2e", "../x", "a/../..", "@evil.test", "?x=1", "#x", "\\"),
    );
    fc.assert(
      fc.property(value, value, value, value, (owner, repo, path, ref) => {
        const url = callRequest(TABLE, "file", { owner, repo, path, ref });
        if (!url.ok) return;
        const parsed = new URL(url.value.url);
        expect(parsed.origin).toBe(TABLE.origin);
        expect(parsed.hash).toBe("");
        const parts = parsed.pathname.split("/").map(decodeURIComponent);
        expect(parts).toEqual(["", "repos", owner, repo, "files", path]);
        expect([...parsed.searchParams]).toEqual([["ref", ref]]);
      }),
    );
  });

  test.each<[string, string, CallValues]>([
    ["a call the table does not have", "delete", {}],
    ["a name every object has", "toString", {}],
    ["a value missing from the path", "file", { owner: "o", repo: "r" }],
    ["an empty value", "file", { ...FILE, repo: "" }],
    ["a parent folder", "file", { ...FILE, repo: ".." }],
    ["a step up inside a value", "file", { ...FILE, path: "docs/../../../user" }],
    ["a step up with a backslash", "file", { ...FILE, path: "docs\\..\\x" }],
    ["half a character", "file", { ...FILE, path: "\ud800" }],
    ["a query the call does not list", "file", { ...FILE, method: "DELETE" }],
  ])("refuses %s", (_, name, values) => {
    const url = callRequest<string>(TABLE, name, values);
    expect(url.ok ? "ok" : url.error.code).toBe("SECURITY_CONNECTOR_REFUSED");
  });

  test("refuses a table that is not https", () => {
    const plain = { ...TABLE, origin: "http://api.example.test" as "https://x" };
    expect(callRequest(plain, "me", {}).ok).toBe(false);
  });
});

describe("a connector's request", () => {
  test("is a GET that carries the key and fixed headers, and nothing else", async () => {
    const seen: { method: string; headers: Record<string, string> }[] = [];
    const asked = provider((request) => {
      seen.push({ method: request.method, headers: Object.fromEntries(request.headers) });
      return new Response("hello", { headers: { link: "<next>" } });
    });
    const reply = await get();
    if (!reply.ok) throw new Error(reply.error.message);
    expect(new TextDecoder().decode(reply.value.bytes)).toBe("hello");
    expect(reply.value.headers.get("link")).toBe("<next>");
    expect(asked).toEqual(["https://api.example.test/repos/o/r/files/docs%2Fa%20b.md?ref=main"]);
    const { method, headers } = seen[0] ?? { method: "", headers: {} };
    expect(method).toBe("GET");
    expect(headers.authorization).toBe(`Bearer ${PLANTED_KEY}`);
    expect(headers["user-agent"]).toBe("assessor-agent");
    expect(headers["x-api-version"]).toBe("1");
    const known = ["accept", "accept-encoding", "authorization", "connection", "host"];
    const extra = Object.keys(headers).filter((name) => !known.includes(name));
    expect(extra.sort()).toEqual(["user-agent", "x-api-version"]);
  });

  test("a call outside the table is refused before anything is sent", async () => {
    const asked = provider(() => new Response("x"));
    const refused = await connectorGet<string>(TABLE, {
      call: "delete",
      values: {},
      authorise: bearer(plantedKey()),
    });
    expect(refused.ok).toBe(false);
    expect(asked).toEqual([]);
  });

  test("a redirect is refused, so the key goes nowhere else", async () => {
    const asked = provider(() => Response.redirect("https://elsewhere.test/x", 302));
    expect((await errorOf(get())).code).toBe("SECURITY_CONNECTOR_REFUSED");
    expect(asked).toHaveLength(1);
  });

  test("a reply past the call's limit is cut off", async () => {
    provider(() => new Response("x".repeat(101)));
    expect((await errorOf(get())).code).toBe("SECURITY_LIMIT_EXCEEDED");
  });

  test.each<[number, Record<string, string>, string, string]>([
    [401, {}, "USER_KEY_REFUSED", "wrong, expired or revoked"],
    [403, {}, "USER_ACCESS_REFUSED", "no access"],
    [404, {}, "USER_NOT_FOUND", "no such item"],
    [429, {}, "INTERNAL_CONNECTOR_LIMITED", "limiting"],
    [403, { "retry-after": "60" }, "INTERNAL_CONNECTOR_LIMITED", "limiting"],
    [403, { "x-ratelimit-remaining": "0" }, "INTERNAL_CONNECTOR_LIMITED", "limiting"],
    [500, {}, "INTERNAL_CONNECTOR_FAILED", "status 500"],
  ])("status %p %p is %p, and never quotes the answer", async (status, headers, code, words) => {
    provider(() => new Response("SERVER WORDS", { status, headers }));
    const error = await errorOf(get());
    expect(error.code).toBe(code as typeof error.code);
    expect(error.message).toContain(words);
    expect(error.message).not.toContain("SERVER WORDS");
    expect(JSON.stringify(error)).not.toContain(PLANTED_KEY);
  });

  test("a 403 that is a rate limit only in its words is not taken for missing access", async () => {
    const words = "You have exceeded a secondary rate limit. Please wait a few minutes.";
    provider(() => Response.json({ message: words }, { status: 403 }));
    const error = await errorOf(get());
    expect(error.code).toBe("INTERNAL_CONNECTOR_LIMITED");
    expect(error.message).not.toContain("secondary");
  });

  test("a silent provider and a stop both end it", async () => {
    provider(() => new Promise<Response>(() => undefined));
    expect((await errorOf(get({ silenceMs: 50 }))).code).toBe("INTERNAL_CONNECTOR_FAILED");
    const sent = Promise.withResolvers<void>();
    provider(() => {
      sent.resolve();
      return new Promise<Response>(() => undefined);
    });
    const stop = new AbortController();
    const running = errorOf(get({ signal: stop.signal }));
    await sent.promise;
    stop.abort();
    expect((await running).code).toBe("USER_CANCELLED");
  });
});

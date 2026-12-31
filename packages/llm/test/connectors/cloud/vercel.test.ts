import { describe, expect, test } from "bun:test";
import type { CloudScope } from "#src/connectors/cloud/types.ts";
import { vercelReader } from "#src/connectors/vercel/reader.ts";
import {
  type Asked,
  linesOf,
  NOW,
  optionsFor,
  provider,
  RANGE,
  textOf,
  unwrapped,
} from "./support.ts";

/** Recorded in shape, synthetic in content: no live account is ever asked (Amendment A8). */
const KEY = "vcp_SYNTHETIC0123456789";
const TEAM: CloudScope = {
  label: "synthetic, every project",
  source: "vercel.com/synthetic",
  values: { teamId: "team_1" },
};
const ONE: CloudScope = { ...TEAM, values: { teamId: "team_1", projectId: "prj_2" } };

const logLine = (n: number) => ({
  timestamp: 1_767_225_600_000 + n,
  projectId: "prj_2",
  level: "error",
  requestMethod: "GET",
  requestPath: `/api/${n}`,
  message: `failed ${n}`,
  clientIp: "203.0.113.9",
});

const REPLIES: Record<string, (asked: Asked) => unknown> = {
  "/v5/user/tokens/current": () => ({ token: { scopes: [{ type: "team", teamId: "team_1" }] } }),
  "/v2/teams/team_1": () => ({ id: "team_1", slug: "synthetic", saml: { enforced: true } }),
  "/v10/projects": ({ url }) =>
    url.searchParams.has("until")
      ? { projects: [{ id: "prj_2", name: "web" }], pagination: { next: null } }
      : { projects: [{ id: "prj_1", name: "api" }], pagination: { next: 17 } },
  "/v10/projects/prj_1/env": () => ({
    envs: [
      { key: "DATABASE_URL", value: "PLANTED-value", type: "encrypted", target: ["production"] },
    ],
  }),
  "/v10/projects/prj_2/env": () => ({ envs: [] }),
  // 150 events, of which those numbered 90 to 109 share one millisecond, over the end of a page.
  "/v3/events": ({ url }) => ({
    events: Array.from({ length: 150 }, (_, n) => ({
      id: `e${n}`,
      createdAt: n >= 90 && n < 110 ? 900 : 1_000 - n,
      type: "login",
      user: { username: "ana" },
    }))
      .toSorted((a, b) => b.createdAt - a.createdAt)
      .filter(({ createdAt }) => createdAt < Date.parse(url.searchParams.get("until") ?? ""))
      .slice(0, 100),
  }),
  "/v1/drains": () => ({
    drains: [
      { name: "d", delivery: { endpoint: "https://logs.example.test/receiver/PLANTED?t=1" } },
    ],
  }),
  // Two pages of runtime logs: the second is asked for with the first page's cursor.
  "/v1/observability/events": ({ body }) =>
    JSON.parse(body).cursor === "c2"
      ? { events: [logLine(2)], pagination: { hasMore: false, nextCursor: null } }
      : { events: [logLine(0), logLine(1)], pagination: { hasMore: true, nextCursor: "c2" } },
};
const play = (replaced: typeof REPLIES = {}) =>
  provider((asked) => {
    const reply = { ...REPLIES, ...replaced }[asked.url.pathname];
    return reply === undefined ? undefined : Response.json(reply(asked));
  });
const reader = () => vercelReader(optionsFor(KEY));

describe("the Vercel reader", () => {
  test("offers the team and each of its projects", async () => {
    const requests = play();
    expect(unwrapped(await reader().account())).toBe("synthetic");
    const { scopes, cut } = unwrapped(await reader().scopes());
    expect(cut).toBe(false);
    expect(scopes).toEqual([
      TEAM,
      {
        label: "synthetic, only api",
        source: "vercel.com/synthetic/api",
        values: { teamId: "team_1", projectId: "prj_1" },
      },
      {
        label: "synthetic, only web",
        source: "vercel.com/synthetic/web",
        values: { teamId: "team_1", projectId: "prj_2" },
      },
    ]);
    expect(new Set(requests.map(({ method }) => method))).toEqual(new Set(["GET"]));
    expect(requests[0]?.headers.get("authorization")).toBe(`Bearer ${KEY}`);
  });

  test.each([
    { token: { scopes: [{ type: "user" }] } },
    { token: { scopes: [{ type: "team", teamId: "team_1" }, { type: "user" }] } },
    { token: {} },
  ])("a token that reaches the whole account is refused: %j", async (reply) => {
    play({ "/v5/user/tokens/current": () => reply });
    const refused = await reader().account();
    expect(refused.ok ? "" : refused.error.code).toBe("USER_KEY_REFUSED");
  });

  test("keeps the names of variables and never a value", async () => {
    play();
    const text = await textOf(reader(), "configuration/environment-variables.txt", TEAM);
    expect(linesOf(text)).toEqual([
      "project: api; name: DATABASE_URL; kind: encrypted; for: production",
      "project: web; none",
    ]);
    expect(text).not.toContain("PLANTED");
  });

  test("one project's import reads that project alone", async () => {
    const requests = play();
    const variables = await textOf(reader(), "configuration/environment-variables.txt", ONE);
    expect(linesOf(variables)).toEqual(["project: web; none"]);
    expect(requests.map(({ url }) => url.pathname)).not.toContain("/v10/projects/prj_1/env");
    await textOf(reader(), "logging/activity.txt", ONE);
    expect(requests.at(-1)?.url.searchParams.get("projectIds")).toBe("prj_2");
  });

  test("the activity log goes on from its oldest event, and misses and repeats none", async () => {
    play();
    const text = await textOf(reader(), "logging/activity.txt", TEAM);
    const ids = linesOf(text).map((line) => line.split("id: ").at(-1));
    expect(ids).toHaveLength(150);
    expect(new Set(ids).size).toBe(150);
    expect(text).not.toContain("cut off");
  });

  test("the activity log is asked for by ISO times, as Vercel's command line does", async () => {
    const requests = play();
    await textOf(reader(), "logging/activity.txt", TEAM);
    const [first, second] = requests.map(({ url }) => url.searchParams);
    expect(first?.get("since")).toBe("2026-01-01T00:00:00Z");
    expect(first?.get("until")).toBe("2026-01-31T00:00:00Z");
    // The next page goes on from the oldest event's own millisecond, 900.
    expect(second?.get("until")).toBe("1970-01-01T00:00:00.901Z");
  });

  test("a page that only repeats the last is not asked for for ever", async () => {
    const same = Array.from({ length: 100 }, (_, n) => ({ id: `e${n}`, createdAt: 5, type: "x" }));
    const requests = play({ "/v3/events": () => ({ events: same }) });
    const text = await textOf(reader(), "logging/activity.txt", TEAM);
    expect(linesOf(text)).toHaveLength(100);
    expect(text).toContain("cut off here");
    expect(requests).toHaveLength(2);
  });

  test("where logs are sent is named by host, since an address can hold a secret", async () => {
    play();
    const text = await textOf(reader(), "logging/drains.txt", TEAM);
    expect(linesOf(text)).toEqual(["name: d; to: https://logs.example.test"]);
  });

  test("runtime logs are read page by page, for the time range and fields asked", async () => {
    const requests = play();
    const text = await textOf(reader(), "logging/runtime-logs.txt", ONE);
    expect(linesOf(text)).toEqual([0, 1, 2].map((n) => expect.stringContaining(`failed ${n}`)));
    expect(linesOf(text)[0]).toBe(
      "time: 2026-01-01T00:00:00.000Z; project: prj_2; level: error; method: GET; path: /api/0; message: failed 0",
    );
    expect(text).not.toContain("203.0.113.9");
    expect(requests.map(({ method }) => method)).toEqual(["POST", "POST"]);
    const [first, second] = requests;
    expect(first?.url.searchParams.get("teamId")).toBe("team_1");
    expect(first?.headers.get("x-vercel-observability-query-reason")).toBe("aa/evidence-import");
    expect(JSON.parse(first?.body ?? "")).toMatchObject({
      event: "vercel.log",
      order: "desc",
      limit: 100,
      scope: { ownerId: "team_1", projectIds: ["prj_2"] },
      timeRange: { start: "2026-01-01T00:00:00Z", end: "2026-01-31T00:00:00Z" },
    });
    expect(JSON.parse(first?.body ?? "").select).not.toContain("clientIp");
    expect(JSON.parse(second?.body ?? "").cursor).toBe("c2");
  });

  test("runtime logs are never asked for further back than Vercel keeps them", async () => {
    const requests = play();
    const read = reader().reads.find(({ path }) => path === "logging/runtime-logs.txt");
    if (read === undefined) throw new Error("no runtime logs");
    const range = { from: NOW.subtract({ hours: 24 * 84 }), to: NOW };
    const document = unwrapped(await reader().document(read, TEAM, range));
    const text = new TextDecoder().decode(document.bytes);
    expect(text).toContain("Time range asked for: 2026-01-01T00:00:00Z to 2026-01-31T00:00:00Z");
    expect(text).toContain("Vercel keeps runtime logs for 1 hour on Hobby");
    const body = JSON.parse(requests[0]?.body ?? "");
    expect(body.timeRange.start).toBe("2026-01-01T00:00:00Z");
    expect(body.scope).toEqual({ ownerId: "team_1" });
  });

  test("runtime logs are asked over shorter ranges while Vercel refuses the range", async () => {
    const dayBack = NOW.subtract({ hours: 24 }).epochMilliseconds;
    const refusal = { error: { message: "time range is outside retention" } };
    const requests = provider(({ body }) =>
      Date.parse(JSON.parse(body).timeRange.start) < dayBack
        ? Response.json(refusal, { status: 400 })
        : Response.json({ events: [logLine(0)], pagination: { hasMore: false } }),
    );
    const text = await textOf(reader(), "logging/runtime-logs.txt", TEAM);
    expect(linesOf(text)).toEqual([expect.stringContaining("failed 0")]);
    expect(text).toContain("Time range asked for: 2026-01-30T00:00:00Z to 2026-01-31T00:00:00Z");
    const starts = requests.map(({ body }) => JSON.parse(body).timeRange.start);
    expect(starts).toEqual([
      "2026-01-01T00:00:00Z",
      "2026-01-28T00:00:00Z",
      "2026-01-30T00:00:00Z",
    ]);
    expect(text).not.toContain("outside retention");
  });

  test("runtime logs that Vercel refuses at every range say why they are left out", async () => {
    const requests = provider(() => new Response("{}", { status: 400 }));
    const read = reader().reads.find(({ path }) => path === "logging/runtime-logs.txt");
    if (read === undefined) throw new Error("no runtime logs");
    const refused = await reader().document(read, TEAM, RANGE);
    expect(refused.ok ? "" : refused.error.message).toContain("did not take the time range");
    expect(requests).toHaveLength(4);
  });

  test("access groups are not asked for on a plan that does not have them", async () => {
    const requests = play({ "/v1/access-groups": () => ({ accessGroups: [{ name: "ops" }] }) });
    const hobby = { ...TEAM, values: { teamId: "team_1", plan: "hobby" } };
    const text = await textOf(reader(), "identity/access-groups.txt", hobby);
    expect(text).toContain("Access groups are a feature of Vercel's Enterprise plan");
    expect(text).toContain("this team is on hobby");
    expect(requests).toHaveLength(0);
    const enterprise = { ...TEAM, values: { teamId: "team_1", plan: "enterprise" } };
    const listed = await textOf(reader(), "identity/access-groups.txt", enterprise);
    expect(linesOf(listed)[0]).toStartWith("name: ops");
    expect(requests.every(({ url }) => !url.searchParams.has("plan"))).toBe(true);
  });

  test("the team's plan goes with its scopes, and is never sent", async () => {
    const requests = play({
      "/v2/teams/team_1": () => ({ id: "team_1", slug: "synthetic", billing: { plan: "hobby" } }),
    });
    const { scopes } = unwrapped(await reader().scopes());
    expect(scopes[0]?.values).toEqual({ teamId: "team_1", plan: "hobby" });
    expect(requests.every(({ url }) => !url.search.includes("hobby"))).toBe(true);
  });

  test.each([402, 403])("runtime logs that may not be read (%p) are refused", async (status) => {
    provider(() => new Response("{}", { status }));
    const read = reader().reads.find(({ path }) => path === "logging/runtime-logs.txt");
    if (read === undefined) throw new Error("no runtime logs");
    const range = { from: NOW.subtract({ hours: 1 }), to: NOW };
    const refused = await reader().document(read, TEAM, range);
    expect(refused.ok ? "" : refused.error.code).toBe("USER_ACCESS_REFUSED");
  });

  test("an empty log or drain list says what it means", async () => {
    play({
      "/v1/drains": () => ({ drains: [] }),
      "/v1/observability/events": () => ({ events: [], pagination: { hasMore: false } }),
    });
    expect(linesOf(await textOf(reader(), "logging/drains.txt", TEAM))).toEqual([
      "No drains are set up.",
    ]);
    expect(linesOf(await textOf(reader(), "logging/runtime-logs.txt", TEAM))).toEqual([
      "Vercel kept no runtime log lines for this time range.",
    ]);
  });

  test("a project with no firewall settings says so", async () => {
    play();
    expect(linesOf(await textOf(reader(), "network/firewall.txt", ONE))).toEqual([
      "project: web; not set",
    ]);
  });
});

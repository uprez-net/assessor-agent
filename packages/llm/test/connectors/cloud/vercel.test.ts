import { describe, expect, test } from "bun:test";
import type { CloudScope } from "#src/connectors/cloud/types.ts";
import { vercelReader } from "#src/connectors/vercel/reader.ts";
import { type Asked, linesOf, optionsFor, provider, textOf, unwrapped } from "./support.ts";

/** Recorded in shape, synthetic in content: no live account is ever asked (Amendment A8). */
const KEY = "vcp_SYNTHETIC0123456789";
const TEAM: CloudScope = {
  label: "synthetic, every project",
  source: "vercel.com/synthetic",
  values: { teamId: "team_1" },
};
const ONE: CloudScope = { ...TEAM, values: { teamId: "team_1", projectId: "prj_2" } };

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
      .filter(({ createdAt }) => createdAt < Number(url.searchParams.get("until")))
      .slice(0, 100),
  }),
  "/v1/drains": () => ({
    drains: [
      { name: "d", delivery: { endpoint: "https://logs.example.test/receiver/PLANTED?t=1" } },
    ],
  }),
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

  test("a project with no firewall settings says so", async () => {
    play();
    expect(linesOf(await textOf(reader(), "network/firewall.txt", ONE))).toEqual([
      "project: web; not set",
    ]);
  });
});

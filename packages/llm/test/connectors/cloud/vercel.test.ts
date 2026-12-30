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
  "/v3/events": ({ url }) =>
    url.searchParams.get("until") === "1"
      ? { events: [{ createdAt: 1, type: "last", id: "e" }] }
      : {
          events: Array.from({ length: 100 }, (_, index) => ({
            createdAt: 101 - index,
            type: "login",
            user: { username: "ana" },
          })),
        },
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
    expect(unwrapped(await reader().scopes())).toEqual([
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

  test("the activity log goes on from its oldest event", async () => {
    const requests = play();
    const lines = linesOf(await textOf(reader(), "logging/activity.txt", TEAM));
    expect(lines).toHaveLength(101);
    expect(lines[0]).toBe("time: 1970-01-01T00:00:00.101Z; event: login; by: ana");
    expect(requests.map(({ url }) => url.searchParams.get("until"))).toEqual([
      String(Temporal.Instant.from("2026-01-31T00:00:00Z").epochMilliseconds),
      "1",
    ]);
  });

  test("a project with no firewall settings says so", async () => {
    play();
    expect(linesOf(await textOf(reader(), "network/firewall.txt", ONE))).toEqual([
      "project: web; not set",
    ]);
  });
});

import { describe, expect, test } from "bun:test";
import { azureReader } from "#src/connectors/azure/reader.ts";
import { nextPage } from "#src/connectors/azure/reads.ts";
import { type Asked, linesOf, optionsFor, provider, textOf, unwrapped } from "./support.ts";

/** Recorded in shape, synthetic in content: no live account is ever asked (Amendment A8). */
const TENANT = "00000000-0000-4000-8000-000000000001";
const APP = "00000000-0000-4000-8000-000000000002";
const SECRET = "SYNTHETIC~secret";
const SCOPE = {
  label: "Synthetic (sub-1)",
  source: "azure/sub-1",
  values: { subscription: "sub-1" },
};
const P = "/subscriptions/sub-1/providers/Microsoft.";
const REPLIES: Record<string, (asked: Asked) => object> = {
  [`/${TENANT}/oauth2/v2.0/token`]: () => ({ access_token: "synthetic-token", expires_in: 3599 }),
  "/subscriptions": () => ({ value: [{ subscriptionId: "sub-1", displayName: "Synthetic" }] }),
  [`${P}Authorization/roleAssignments`]: ({ url }) =>
    url.searchParams.has("$skiptoken")
      ? { value: [{ properties: { principalId: "p2" } }] }
      : {
          value: [{ properties: { principalId: "p1", scope: "/" } }],
          nextLink: `https://elsewhere.test${url.pathname}?api-version=9&$skiptoken=t%2F1`,
        },
  [`${P}Insights/eventtypes/management/values`]: () => ({ value: [{ caller: "ana" }] }),
  [`${P}Sql/servers`]: ({ url }) => ({
    value: [
      {
        name: "sql",
        properties: url.searchParams.has("$expand")
          ? { administrators: { azureADOnlyAuthentication: true } }
          : {},
      },
    ],
  }),
  [`${P}PolicyInsights/policyStates/latest/summarize`]: () => ({
    value: [
      { policyAssignments: [{ policyAssignmentId: "a", results: { nonCompliantResources: 3 } }] },
    ],
  }),
};
const play = (replaced: typeof REPLIES = {}) =>
  provider((asked) => {
    const reply = { ...REPLIES, ...replaced }[asked.url.pathname];
    return reply === undefined ? undefined : Response.json(reply(asked));
  });
const reader = () => azureReader(optionsFor(`${TENANT}:${APP}:${SECRET}`));

describe("the Azure reader", () => {
  test("signs in as the application, and offers its subscriptions", async () => {
    const requests = play();
    expect(unwrapped(await reader().account())).toBe(APP);
    expect(unwrapped(await reader().scopes())).toEqual({ scopes: [SCOPE], cut: false });
    const [signIn, , listing] = requests;
    expect(signIn?.url.host).toBe("login.microsoftonline.com");
    expect(Object.fromEntries(new URLSearchParams(signIn?.body))).toEqual({
      client_id: APP,
      client_secret: SECRET,
      grant_type: "client_credentials",
      scope: "https://management.azure.com/.default",
    });
    expect(listing?.headers.get("authorization")).toBe("Bearer synthetic-token");
    expect(JSON.stringify([...(listing?.headers ?? [])])).not.toContain(SECRET);
  });

  test("the next page is asked for at Azure itself, whatever address the reply gives", async () => {
    const requests = play();
    expect(linesOf(await textOf(reader(), "identity/role-assignments.txt", SCOPE))).toEqual([
      "principal: p1; on: /",
      "principal: p2",
    ]);
    const second = requests.at(-1)?.url;
    expect(second?.host).toBe("management.azure.com");
    expect(second?.searchParams.get("$skiptoken")).toBe("t/1");
    expect(second?.searchParams.get("api-version")).toBe("2022-04-01");
  });

  test("an address for the next page with no token in it cannot be followed", () => {
    expect(nextPage({})).toBeUndefined();
    expect(nextPage({ nextLink: "https://management.azure.com/x?$skip=5" })).toBe("unreachable");
    expect(nextPage({ nextLink: "not an address" })).toBe("unreachable");
  });

  test("a list of subscriptions that cannot be read to its end says so", async () => {
    const nextLink = "https://management.azure.com/subscriptions?$skip=5";
    play({ "/subscriptions": () => ({ value: [{ subscriptionId: "sub-1" }], nextLink }) });
    const { scopes, cut } = unwrapped(await reader().scopes());
    expect(scopes).toHaveLength(1);
    expect(cut).toBe(true);
  });

  test("the activity log is asked for by time", async () => {
    const requests = play();
    await textOf(reader(), "logging/activity.txt", SCOPE);
    expect(requests.at(-1)?.url.searchParams.get("$filter")).toBe(
      "eventTimestamp ge '2026-01-01T00:00:00Z' and eventTimestamp le '2026-01-31T00:00:00Z'",
    );
  });

  test("a SQL server says who may sign in", async () => {
    const requests = play();
    expect(linesOf(await textOf(reader(), "data/sql-servers.txt", SCOPE))).toEqual([
      "server: sql; Entra sign-in only: true",
    ]);
    expect(requests.at(-1)?.url.searchParams.get("$expand")).toBe("administrators/activedirectory");
  });

  test("policy results come as a summary", async () => {
    const requests = play();
    expect(linesOf(await textOf(reader(), "configuration/policy-results.txt", SCOPE))).toEqual([
      "policy: a; resources that fail: 3",
    ]);
    expect(requests.at(-1)).toMatchObject({ method: "POST", body: "{}" });
  });
});

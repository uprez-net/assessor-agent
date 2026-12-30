import { describe, expect, test } from "bun:test";
import { googleReader } from "#src/connectors/google-cloud/reader.ts";
import { type Asked, linesOf, NOW, optionsFor, provider, textOf, unwrapped } from "./support.ts";

/** Recorded in shape, synthetic in content: no live account is ever asked (Amendment A8). */
const EMAIL = "reader@synthetic.iam.gserviceaccount.com";
const KEY = JSON.stringify({ client_email: EMAIL, private_key_id: "k1", private_key: "QUJD" });
const SCOPE = {
  label: "Synthetic (synthetic-1)",
  source: "google-cloud/synthetic-1",
  values: { project: "synthetic-1" },
};
const P = "/v1/projects/synthetic-1";
const REPLIES: Record<string, (asked: Asked) => object> = {
  "/token": ({ body }) => ({
    access_token: `token-for-${scopeIn(body)}`,
    expires_in: 3599,
  }),
  "/v3/projects:search": () => ({
    projects: [{ projectId: "synthetic-1", displayName: "Synthetic" }, { projectId: "two" }],
  }),
  "/v3/projects/synthetic-1:getIamPolicy": () => ({
    bindings: [{ role: "roles/owner", members: ["user:ana@example.test", "group:ops"] }],
  }),
  "/v2/entries:list": ({ body }) =>
    JSON.parse(body).pageToken === undefined
      ? { nextPageToken: "p2" }
      : { entries: [{ timestamp: "2026-01-02T00:00:00Z", textPayload: "PLANTED", insertId: "i" }] },
  "/compute/v1/projects/synthetic-1/aggregated/instances": () => ({
    items: {
      "zones/a": { instances: [{ name: "vm", metadata: { items: [{ value: "PLANTED" }] } }] },
      "zones/b": { warning: { code: "NO_RESULTS_ON_PAGE" } },
    },
  }),
  [`${P}/locations`]: () => ({
    locations: [{ name: "projects/synthetic-1/locations/au", locationId: "au" }],
  }),
  "/v2/projects/synthetic-1/locations/au/services": () => ({
    services: [{ name: "web", ingress: "INGRESS_TRAFFIC_ALL" }],
  }),
  [`${P}/locations/au/keyRings`]: () => ({
    keyRings: [{ name: "projects/synthetic-1/locations/au/keyRings/main" }],
  }),
  [`${P}/locations/au/keyRings/main/cryptoKeys`]: () => ({
    cryptoKeys: [{ name: "data", rotationPeriod: "7776000s" }],
  }),
};
const assertionIn = (body: string) => new URLSearchParams(body).get("assertion") ?? "";
const claimsIn = (body: string) => {
  const [, claims = ""] = assertionIn(body).split(".");
  return JSON.parse(atob(claims.replaceAll("-", "+").replaceAll("_", "/")));
};
const scopeIn = (body: string) => String(claimsIn(body).scope).split("/").at(-1);
const play = (replaced: Record<string, () => Response> = {}) =>
  provider((asked) => {
    const reply = REPLIES[asked.url.pathname];
    return (
      replaced[asked.url.pathname]?.() ??
      (reply === undefined ? undefined : Response.json(reply(asked)))
    );
  });
const reader = () => googleReader(optionsFor(KEY));

describe("the Google Cloud reader", () => {
  test("signs in as the service account and offers its projects", async () => {
    const requests = play();
    expect(unwrapped(await reader().account())).toBe(EMAIL);
    const iat = NOW.epochMilliseconds / 1000;
    expect(claimsIn(requests[0]?.body ?? "")).toEqual({
      iss: EMAIL,
      scope: "https://www.googleapis.com/auth/cloud-platform.read-only",
      aud: "https://oauth2.googleapis.com/token",
      iat,
      exp: iat + 3600,
    });
    // What is signed is the statement itself; the stand-in signature is the bytes it was given.
    const [header, claims, signature = ""] = assertionIn(requests[0]?.body ?? "").split(".");
    const signed = Uint8Array.fromBase64(signature, { alphabet: "base64url" });
    expect(new TextDecoder().decode(signed)).toBe(`${header}.${claims}`);
    expect(unwrapped(await reader().scopes())).toEqual({
      scopes: [SCOPE, { label: "two", source: "google-cloud/two", values: { project: "two" } }],
      cut: false,
    });
    // The private key itself is sent nowhere.
    expect(requests.map(({ body }) => body).join()).not.toContain("QUJD");
  });

  test("each service gets a token for no more than it needs, and one is used again", async () => {
    const requests = play();
    const one = reader();
    await textOf(one, "identity/access-policy.txt", SCOPE);
    await textOf(one, "logging/admin-activity.txt", SCOPE);
    await textOf(one, "compute/instances.txt", SCOPE);
    const tokens = requests.filter(({ url }) => url.pathname === "/token");
    expect(tokens.map(({ body }) => scopeIn(body))).toEqual([
      "cloud-platform.read-only",
      "compute.readonly",
    ]);
    expect(requests.at(-1)?.headers.get("authorization")).toBe("Bearer token-for-compute.readonly");
  });

  test("a log is asked for by time, page by page, without its messages", async () => {
    const requests = play();
    const text = await textOf(reader(), "logging/application-errors.txt", SCOPE);
    expect(linesOf(text)).toEqual(["time: 2026-01-02T00:00:00Z; id: i"]);
    const [, first, second] = requests.map(({ body }) => body);
    expect(JSON.parse(first ?? "")).toMatchObject({
      resourceNames: ["projects/synthetic-1"],
      filter:
        'timestamp>="2026-01-01T00:00:00Z" AND timestamp<"2026-01-31T00:00:00Z" AND severity>=ERROR AND NOT logName:"cloudaudit.googleapis.com"',
    });
    expect(JSON.parse(second ?? "").pageToken).toBe("p2");
  });

  test("machines of every zone are listed without their metadata", async () => {
    play();
    const text = await textOf(reader(), "compute/instances.txt", SCOPE);
    expect(linesOf(text)).toEqual(["machine: vm"]);
  });

  test("KMS keys are found under each location and key ring", async () => {
    play();
    expect(linesOf(await textOf(reader(), "data/kms-keys.txt", SCOPE))).toEqual([
      "location: au; key ring: projects/synthetic-1/locations/au/keyRings/main; key: data; rotates every: 7776000s",
    ]);
  });

  test("Cloud Run is asked place by place", async () => {
    const requests = play();
    expect(linesOf(await textOf(reader(), "compute/run-services.txt", SCOPE))).toEqual([
      "location: au; service: web; reachable from: INGRESS_TRAFFIC_ALL",
    ]);
    expect(requests.map(({ url }) => url.pathname)).not.toContain(
      "/v2/projects/synthetic-1/locations/-/services",
    );
  });

  test("a key that Google no longer takes is said to be one", async () => {
    play({ "/token": () => Response.json({ error: "invalid_grant" }, { status: 400 }) });
    const refused = await reader().account();
    expect(refused.ok ? "" : refused.error.code).toBe("USER_KEY_REFUSED");
  });
});

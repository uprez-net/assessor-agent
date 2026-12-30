import { describe, expect, test } from "bun:test";
import { awsReader } from "#src/connectors/aws/reader.ts";
import { type Asked, linesOf, optionsFor, provider, RANGE, textOf, unwrapped } from "./support.ts";

/** Recorded in shape, synthetic in content: no live account is ever asked (Amendment A8). */
const KEY = "AKIASYNTHETIC0123456:SYNTHETIC/secret+0123456789";
const SCOPE = {
  label: "Sydney (ap-southeast-2)",
  source: "aws/000000000000/ap-southeast-2",
  values: { region: "ap-southeast-2" },
};
const identity = (arn: string) =>
  `<GetCallerIdentityResponse><GetCallerIdentityResult><Arn>${arn}</Arn><UserId>U</UserId><Account>000000000000</Account></GetCallerIdentityResult></GetCallerIdentityResponse>`;

/** Replies by operation: the form's action, the header's operation, or the method and path. */
const REPLIES: Record<string, (asked: Asked) => string | object | Response> = {
  GetCallerIdentity: () => identity("arn:aws:iam::000000000000:user/reader"),
  ListUsers: ({ body }) =>
    body.includes("Marker")
      ? "<ListUsersResponse><ListUsersResult><Users><member><UserName>ben</UserName></member></Users><IsTruncated>false</IsTruncated></ListUsersResult></ListUsersResponse>"
      : "<ListUsersResponse><ListUsersResult><Users><member><UserName>ana</UserName></member></Users><IsTruncated>true</IsTruncated><Marker>m/1=</Marker></ListUsersResult></ListUsersResponse>",
  ListMFADevices: ({ body }) =>
    `<ListMFADevicesResponse><ListMFADevicesResult><MFADevices>${body.includes("ana") ? "<member><SerialNumber>arn:mfa</SerialNumber></member>" : ""}</MFADevices></ListMFADevicesResult></ListMFADevicesResponse>`,
  DescribeRegions: () =>
    `<DescribeRegionsResponse><regionInfo>${["us-east-1", "ap-southeast-2"].map((name) => `<item><regionName>${name}</regionName></item>`).join("")}</regionInfo></DescribeRegionsResponse>`,
  LookupEvents: () => ({
    Events: [
      {
        EventTime: 1767225600.5,
        EventName: "PutBucketPolicy",
        Username: "ana",
        CloudTrailEvent: "{PLANTED}",
      },
    ],
  }),
  "GET /": () =>
    "<ListAllMyBucketsResult><Buckets><Bucket><Name>logs</Name></Bucket><Bucket><Name>open</Name></Bucket></Buckets></ListAllMyBucketsResult>",
  "GET /logs": () =>
    "<PublicAccessBlockConfiguration><BlockPublicAcls>true</BlockPublicAcls></PublicAccessBlockConfiguration>",
  "GET /open": () =>
    new Response("<Error><Code>NoSuchPublicAccessBlockConfiguration</Code></Error>", {
      status: 404,
    }),
  "GET /2015-03-31/functions": () => ({
    Functions: [
      { FunctionName: "f", Runtime: "nodejs24.x", Environment: { Variables: { A: "PLANTED" } } },
    ],
  }),
  DescribeDBInstances: () =>
    "<DescribeDBInstancesResponse><DescribeDBInstancesResult><DBInstances><DBInstance><DBInstanceIdentifier>db</DBInstanceIdentifier><StorageEncrypted>true</StorageEncrypted><EnabledCloudwatchLogsExports><member>audit</member><member>error</member></EnabledCloudwatchLogsExports><PendingModifiedValues><MasterUserPassword>PLANTED</MasterUserPassword></PendingModifiedValues></DBInstance></DBInstances></DescribeDBInstancesResult></DescribeDBInstancesResponse>",
};
const operationOf = ({ url, method, headers, body }: Asked) =>
  new URLSearchParams(body).get("Action") ??
  headers.get("x-amz-target")?.split(".").at(-1) ??
  `${method} ${url.pathname}`;
const play = (replaced: typeof REPLIES = {}) =>
  provider((asked) => {
    const reply = { ...REPLIES, ...replaced }[operationOf(asked)]?.(asked);
    if (reply === undefined || reply instanceof Response) return reply;
    return typeof reply === "string" ? new Response(reply) : Response.json(reply);
  });
const reader = () => awsReader(optionsFor(KEY));

describe("the AWS reader", () => {
  test("names the account, and offers its Regions with Australia's first", async () => {
    const requests = play();
    expect(unwrapped(await reader().account())).toBe("000000000000");
    const { scopes, cut } = unwrapped(await reader().scopes());
    expect(scopes[0]).toEqual(SCOPE);
    expect(cut).toBe(false);
    expect(requests[0]).toMatchObject({
      method: "POST",
      body: "Action=GetCallerIdentity&Version=2011-06-15",
    });
    expect(requests[0]?.url.href).toBe("https://sts.ap-southeast-2.amazonaws.com/");
    // The secret signs each request and is in none.
    for (const { headers, body, url } of requests) {
      expect(JSON.stringify([...headers]) + body + url).not.toContain("SYNTHETIC/secret");
      expect(headers.get("authorization")).toStartWith("AWS4-HMAC-SHA256 Credential=AKIASYNTHETIC");
    }
  });

  test("offers only the Regions the account has on, or all when it may not ask", async () => {
    play();
    const labels = async () => unwrapped(await reader().scopes()).scopes.map(({ label }) => label);
    const listed = await labels();
    expect(listed).toHaveLength(2);
    expect(listed.join()).not.toContain("may not be switched on");
    play({ DescribeRegions: () => new Response("UnauthorizedOperation", { status: 403 }) });
    const [home = "", ...others] = await labels();
    expect(home).toBe(SCOPE.label);
    expect(others.join()).toContain("(ap-southeast-4)");
    for (const label of others) expect(label).toEndWith(", may not be switched on");
  });

  test("a database names the logs it sends", async () => {
    play();
    const text = await textOf(reader(), "data/databases.txt", SCOPE);
    expect(linesOf(text)[0]).toContain("logs sent: audit, error");
  });

  test("a root user's key is refused", async () => {
    play({ GetCallerIdentity: () => identity("arn:aws:iam::000000000000:root") });
    const refused = await reader().account();
    expect(refused.ok ? "" : refused.error.code).toBe("USER_KEY_REFUSED");
  });

  test("users come page by page, and one with no second factor is a line", async () => {
    const requests = play();
    expect(linesOf(await textOf(reader(), "identity/user-mfa.txt", SCOPE))).toEqual([
      "user: ana; device: arn:mfa",
      "user: ben; none",
    ]);
    expect(requests.map(({ body }) => body)).toContain(
      "Marker=m%2F1%3D&Action=ListUsers&Version=2010-05-08",
    );
    expect(new Set(requests.map(({ url }) => url.host))).toEqual(new Set(["iam.amazonaws.com"]));
  });

  test("the log of changes is asked for by time, and keeps no request in full", async () => {
    const requests = play();
    const text = await textOf(reader(), "logging/changes.txt", SCOPE);
    expect(linesOf(text)).toEqual([
      "time: 2026-01-01T00:00:00.500Z; event: PutBucketPolicy; by: ana",
    ]);
    expect(JSON.parse(requests[0]?.body ?? "")).toEqual({
      StartTime: RANGE.from.epochMilliseconds / 1000,
      EndTime: RANGE.to.epochMilliseconds / 1000,
      MaxResults: 50,
      LookupAttributes: [{ AttributeKey: "ReadOnly", AttributeValue: "false" }],
    });
    expect(requests[0]?.headers.get("content-type")).toBe("application/x-amz-json-1.1");
  });

  test("a bucket with no public access block says so", async () => {
    const requests = play();
    expect(linesOf(await textOf(reader(), "data/bucket-public-access.txt", SCOPE))).toEqual([
      "bucket: logs; BlockPublicAcls: true",
      "bucket: open; not set",
    ]);
    expect(requests[0]?.url.searchParams.get("bucket-region")).toBe("ap-southeast-2");
    expect(requests[1]?.url.search).toBe("?publicAccessBlock=");
  });

  test.each(["compute/functions.txt", "data/databases.txt"])(
    "%s keeps no variable and no password",
    async (path) => {
      play();
      const text = await textOf(reader(), path, SCOPE);
      expect(linesOf(text)).toHaveLength(1);
      expect(text).not.toContain("PLANTED");
    },
  );

  test.each([
    [400, "ExpiredTokenException", "USER_KEY_REFUSED"],
    [403, "SignatureDoesNotMatch", "USER_KEY_REFUSED"],
    [403, "AccessDenied", "USER_ACCESS_REFUSED"],
    [401, "InvalidAccessException", "USER_ACCESS_REFUSED"],
    [400, "AccessDeniedException", "USER_ACCESS_REFUSED"],
    [400, "SomethingElse", "INTERNAL_CONNECTOR_FAILED"],
  ])("a %p with %s is read by its code", async (status, code, expected) => {
    play({ GetCallerIdentity: () => new Response(JSON.stringify({ __type: code }), { status }) });
    const refused = await reader().account();
    expect(refused.ok ? "" : refused.error.code).toBe(expected as never);
  });

  test("a Region that is not switched on is no fault of the key, and a bad key still is", async () => {
    const off = () => new Response("AuthFailure", { status: 401 });
    const [read] = reader().reads.filter(({ path }) => path === "logging/changes.txt");
    if (read === undefined) throw new Error("no such read");
    const refusedIn = async (region: string) => {
      const refused = await reader().document(read, { ...SCOPE, values: { region } }, RANGE);
      return refused.ok ? "" : refused.error.code;
    };
    play({ LookupEvents: off });
    expect(await refusedIn("ap-southeast-4")).toBe("USER_ACCESS_REFUSED");
    expect(await refusedIn("ap-southeast-2")).toBe("USER_KEY_REFUSED");
    play({ LookupEvents: off, GetCallerIdentity: off });
    expect(await refusedIn("ap-southeast-4")).toBe("USER_KEY_REFUSED");
  });

  test("a Region that is not on the list is never asked", async () => {
    const requests = play();
    const [read] = reader().reads;
    if (read === undefined) throw new Error("no reads");
    const scope = { ...SCOPE, values: { region: "evil.test/" } };
    expect((await reader().document(read, scope, RANGE)).ok).toBe(false);
    expect(requests).toEqual([]);
  });
});

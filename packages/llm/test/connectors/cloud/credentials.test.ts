import { describe, expect, test } from "bun:test";
import type { Connector } from "@aa/core";
import { connectorKeyFrom } from "#src/connectors/cloud/credentials.ts";
import { unwrapped } from "./support.ts";

/** Synthetic: no real key (guardrail 10). */
const ID = "AKIASYNTHETIC0123456";
const SECRET = "SYNTHETIC/secret+0123456789abcdefghijklm";
const TENANT = "00000000-0000-4000-8000-000000000001";
const APP = "00000000-0000-4000-8000-000000000002";
const kept = (connector: Connector, text: string) =>
  unwrapped(connectorKeyFrom(connector, text)).reveal();
const codeOf = (connector: Connector, text: string) => {
  const key = connectorKeyFrom(connector, text);
  return key.ok ? "" : key.error.code;
};

describe("a key as the assessor is given it", () => {
  test("AWS: by hand, with a session, or as the aws tool prints it", () => {
    expect(kept("aws", ` ${ID}:${SECRET}\n`)).toBe(`${ID}:${SECRET}`);
    expect(kept("aws", `${ID}:${SECRET}:SYNTHETICsession0123`)).toEndWith(":SYNTHETICsession0123");
    const AccessKey = { UserName: "x", AccessKeyId: ID, SecretAccessKey: SECRET };
    expect(kept("aws", JSON.stringify({ AccessKey }, null, 2))).toBe(`${ID}:${SECRET}`);
    const Credentials = { ...AccessKey, SessionToken: "SYNTHETICsession0123" };
    expect(kept("aws", JSON.stringify({ Credentials }))).toBe(
      `${ID}:${SECRET}:SYNTHETICsession0123`,
    );
  });

  test("Google Cloud: only what signs in is kept, on one line that fits a keychain entry", () => {
    const file = {
      type: "service_account",
      project_id: "synthetic",
      private_key_id: "abc123",
      private_key: `-----BEGIN PRIVATE KEY-----\n${"QUJD".repeat(16)}\n${"QUJD".repeat(4)}\n-----END PRIVATE KEY-----\n`,
      client_email: "reader@synthetic.iam.gserviceaccount.com",
    };
    const short = kept("google-cloud", JSON.stringify(file, null, 2));
    expect(JSON.parse(short)).toEqual({
      client_email: file.client_email,
      private_key_id: "abc123",
      private_key: "QUJD".repeat(20),
    });
    expect(kept("google-cloud", short)).toBe(short);
    // Pasted into the terminal app, each line break becomes a space.
    expect(kept("google-cloud", JSON.stringify(file, null, 2).replaceAll("\n", " "))).toBe(short);
  });

  test("Azure: by hand, or as the az tool prints it", () => {
    const short = `${TENANT}:${APP}:SYNTHETIC~secret:1`;
    expect(kept("azure", short)).toBe(short);
    const printed = {
      appId: APP,
      displayName: "x",
      password: "SYNTHETIC~secret:1",
      tenant: TENANT,
    };
    expect(kept("azure", JSON.stringify(printed))).toBe(short);
  });

  test("GitHub and Vercel give one token, kept as it is", () => {
    expect(kept("github", " github_pat_SYNTHETIC ")).toBe("github_pat_SYNTHETIC");
    expect(kept("vercel", "vcp_SYNTHETIC")).toBe("vcp_SYNTHETIC");
  });

  test.each<[Connector, string]>([
    ["aws", SECRET],
    ["aws", `${ID}:short`],
    ["aws", "{}"],
    ["google-cloud", "not json"],
    ["google-cloud", '{"client_email":"a@b","private_key_id":"x","private_key":"%%"}'],
    ["azure", `${TENANT}:${APP}`],
    ["azure", "a:b:SYNTHETICsecret"],
  ])("another provider's key, or part of one, is refused: %s", (connector, text) => {
    expect(codeOf(connector, text)).toBe("USER_INVALID_ARGUMENT");
  });
});

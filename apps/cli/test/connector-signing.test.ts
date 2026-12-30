import { describe, expect, test } from "bun:test";
import { requestSigning } from "@aa/crypto";
import { signedHeaders } from "@aa/llm";

/** The example key that AWS publishes with its test cases; it opens nothing. */
const key = {
  accessKeyId: "AKIDEXAMPLE",
  secretAccessKey: "wJalrXUtnFEMI/K7MDENG+bPxRfiCYEXAMPLEKEY",
};
const signedBy = {
  key,
  region: "us-east-1",
  signing: requestSigning,
  now: () => Temporal.Instant.from("2015-08-30T12:36:00Z"),
};
const signatureOf = (headers: Record<string, string>) =>
  headers.authorization?.split("Signature=").at(1);

describe("AWS Signature Version 4, by AWS's own examples", () => {
  test("get-vanilla", () => {
    const request = { method: "GET", url: "https://example.amazonaws.com/", headers: {} } as const;
    const headers = signedHeaders(request, { ...signedBy, service: "service" });
    expect(signatureOf(headers)).toBe(
      "5fa00fa31553b73ebf1942676e86291e8372ff2a2260956d9b8aae1d763fbf31",
    );
    expect(headers["x-amz-date"]).toBe("20150830T123600Z");
  });

  test("a query and a content type (IAM, ListUsers)", () => {
    const headers = signedHeaders(
      {
        method: "GET",
        url: "https://iam.amazonaws.com/?Action=ListUsers&Version=2010-05-08",
        headers: { "content-type": "application/x-www-form-urlencoded; charset=utf-8" },
      },
      { ...signedBy, service: "iam" },
    );
    expect(headers.authorization).toBe(
      "AWS4-HMAC-SHA256 Credential=AKIDEXAMPLE/20150830/us-east-1/iam/aws4_request, SignedHeaders=content-type;host;x-amz-date, Signature=5d672d79c15b13162d9279b0855cfba6789a8edb4c82c400e06b5924a6f2b5d7",
    );
  });

  test("a temporary key's session goes with the request, and is signed", () => {
    const request = { method: "GET", url: "https://example.amazonaws.com/", headers: {} } as const;
    const headers = signedHeaders(request, {
      ...signedBy,
      key: { ...key, sessionToken: "SYNTHETIC" },
      service: "s3",
    });
    expect(headers["x-amz-security-token"]).toBe("SYNTHETIC");
    expect(headers.authorization).toContain(
      "SignedHeaders=host;x-amz-content-sha256;x-amz-date;x-amz-security-token",
    );
    // AWS publishes no such example: worked out apart from this code, by its written steps.
    expect(signatureOf(headers)).toBe(
      "8666df53b14aa5f728532ab66eb50a33c26cbdde82334a6c687dea4da59b2a62",
    );
  });
});

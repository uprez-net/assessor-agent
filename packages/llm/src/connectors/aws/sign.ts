import { ok, type RequestSigningPort } from "@aa/core";
import type { OutgoingRequest } from "#src/connectors/calls.ts";
import type { AwsKey } from "#src/connectors/cloud/credentials.ts";
import type { Authorise } from "#src/connectors/request.ts";

/** AWS Signature Version 4: each request is signed, and the secret itself is never sent. */

export interface AwsSigning {
  readonly key: AwsKey;
  readonly service: string;
  readonly region: string;
  readonly signing: RequestSigningPort;
  readonly now: () => Temporal.Instant;
}

const ALGORITHM = "AWS4-HMAC-SHA256";
const encoder = new TextEncoder();
const encoded = (text: string) =>
  encodeURIComponent(text).replace(
    /[!'()*]/g,
    (char) => `%${char.charCodeAt(0).toString(16).toUpperCase()}`,
  );
const byText = ([a]: [string, string], [b]: [string, string]) => (a < b ? -1 : a > b ? 1 : 0);

/** `20150830T123600Z`, as AWS writes a time. */
const stampOf = (now: Temporal.Instant) =>
  now.toString({ smallestUnit: "second" }).replace(/[-:]/g, "");

/** The headers that sign `request`. */
export function signedHeaders(
  request: OutgoingRequest,
  { key, service, region, signing, now }: AwsSigning,
): Record<string, string> {
  const hash = (text: string) => signing.sha256(encoder.encode(text)).toHex();
  const url = new URL(request.url);
  const stamp = stampOf(now());
  const payload = hash(request.body ?? "");
  const added = {
    "x-amz-date": stamp,
    ...(service === "s3" && { "x-amz-content-sha256": payload }),
    ...(key.sessionToken !== undefined && { "x-amz-security-token": key.sessionToken }),
  };
  const type = request.headers["content-type"];
  const target = request.headers["x-amz-target"];
  const headers = Object.entries({
    host: url.host,
    ...(type !== undefined && { "content-type": type }),
    ...(target !== undefined && { "x-amz-target": target }),
    ...added,
  }).sort(byText);
  const names = headers.map(([name]) => name).join(";");
  // Every service but S3 signs its path encoded a second time.
  const path = service === "s3" ? url.pathname : url.pathname.split("/").map(encoded).join("/");
  const query = [...url.searchParams]
    .map(([name, value]): [string, string] => [encoded(name), encoded(value)])
    .sort(byText)
    .map((pair) => pair.join("="))
    .join("&");
  const canonical = [
    request.method,
    path,
    query,
    ...headers.map(([name, value]) => `${name}:${value}`),
    "",
    names,
    payload,
  ].join("\n");
  const scope = [stamp.slice(0, 8), region, service, "aws4_request"];
  const toSign = [ALGORITHM, stamp, scope.join("/"), hash(canonical)].join("\n");
  const signature = [...scope, toSign].reduce<Uint8Array>(
    (secret, part) => signing.hmacSha256(secret, encoder.encode(part)),
    encoder.encode(`AWS4${key.secretAccessKey}`),
  );
  return {
    ...added,
    authorization: `${ALGORITHM} Credential=${key.accessKeyId}/${scope.join("/")}, SignedHeaders=${names}, Signature=${signature.toHex()}`,
  };
}

export const awsSigned =
  (options: AwsSigning): Authorise =>
  async (request) =>
    ok(signedHeaders(request, options));

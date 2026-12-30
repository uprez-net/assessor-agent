import { onTestFinished } from "bun:test";
import { ApiKey, ok, type RequestSigningPort, type Result } from "@aa/core";
import type { CloudReader, CloudScope } from "#src/connectors/cloud/types.ts";
import { routeHostedTo } from "../../hosted-route.ts";

/** What a stand-in provider was asked. */
export interface Asked {
  readonly url: URL;
  readonly method: string;
  readonly headers: Headers;
  readonly body: string;
}
type Answer = (asked: Asked) => Response | undefined;

/** A provider played on 127.0.0.1: each request goes to `answer`; one it does not know is a 404. */
export function provider(answer: Answer): Asked[] {
  const requests: Asked[] = [];
  const server = Bun.serve({
    hostname: "127.0.0.1",
    port: 0,
    async fetch(request) {
      const at = asked.at(-1) ?? "https://nowhere.test";
      const { method, headers } = request;
      const one = { url: new URL(at), method, headers, body: await request.text() };
      requests.push(one);
      return answer(one) ?? new Response("", { status: 404 });
    },
  });
  onTestFinished(() => server.stop(true));
  const { asked } = routeHostedTo({ baseUrl: `http://127.0.0.1:${server.port}` });
  return requests;
}

/** Signatures anyone can read: the real ones are checked in `@aa/crypto` and `apps/cli`. */
export const signing: RequestSigningPort = {
  sha256: () => new Uint8Array(32),
  hmacSha256: () => new Uint8Array(32),
  rs256: async (_, data) => ok(data),
};

export const NOW = Temporal.Instant.from("2026-01-31T00:00:00Z");
export const RANGE = { from: Temporal.Instant.from("2026-01-01T00:00:00Z"), to: NOW };

export function unwrapped<T>(result: Result<T>): T {
  if (!result.ok) throw new Error(`${result.error.code}: ${result.error.message}`);
  return result.value;
}
export const keyOf = (text: string): ApiKey => unwrapped(ApiKey.from(text));
export const optionsFor = (key: string) => ({ key: keyOf(key), signing, now: () => NOW });

/** The text of the document at `path`. */
export async function textOf(reader: CloudReader, path: string, scope: CloudScope) {
  const read = reader.reads.find((candidate) => candidate.path === path);
  if (read === undefined) throw new Error(`no read makes ${path}`);
  const document = unwrapped(await reader.document(read, scope, RANGE));
  return new TextDecoder().decode(document.bytes);
}

/** The lines below a document's heading. */
export const linesOf = (text: string): string[] =>
  text
    .slice(text.indexOf("\n\n") + 2)
    .trimEnd()
    .split("\n");

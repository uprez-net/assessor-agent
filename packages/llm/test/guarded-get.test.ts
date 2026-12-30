import { expect, onTestFinished, test } from "bun:test";
import { aaError } from "@aa/core";
import { guardedGet } from "#src/guarded-get.ts";
import { selfSignedServer } from "./tls-server.ts";

const FAILED = aaError("INTERNAL_UNEXPECTED", "synthetic");
const PROBLEMS = {
  unreachable: FAILED,
  elsewhere: FAILED,
  tooLarge: FAILED,
  cancelled: FAILED,
  status: () => FAILED,
};
const serve = (fetch: (request: Request) => Response) => {
  const server = Bun.serve({ hostname: "127.0.0.1", port: 0, fetch });
  onTestFinished(() => server.stop(true));
  return `http://127.0.0.1:${server.port}`;
};
const plain = { headers: { "x-plain": "yes" }, maxBytes: 10, write: () => undefined };

test("a redirect's target gets the plain headers and never the secret ones", async () => {
  const seen: Headers[] = [];
  const answer = (request: Request) => void seen.push(request.headers);
  const target = serve((request) => {
    answer(request);
    return new Response("x");
  });
  const first = serve((request) => {
    answer(request);
    return Response.redirect(`${target}/x`, 302);
  });
  const secretHeaders = { authorization: "Bearer PLANTED" };
  const got = await guardedGet(
    { ...plain, url: first, secretHeaders, redirectTo: target },
    PROBLEMS,
  );
  expect(got.ok).toBe(true);
  expect(seen.map((headers) => headers.get("authorization"))).toEqual(["Bearer PLANTED", null]);
  expect(seen.map((headers) => headers.get("x-plain"))).toEqual(["yes", "yes"]);
});

test("certificates are checked, whatever NODE_TLS_REJECT_UNAUTHORIZED says", async () => {
  const server = selfSignedServer();
  const before = process.env.NODE_TLS_REJECT_UNAUTHORIZED;
  process.env.NODE_TLS_REJECT_UNAUTHORIZED = "0";
  onTestFinished(() => {
    server.stop();
    if (before === undefined) delete process.env.NODE_TLS_REJECT_UNAUTHORIZED;
    else process.env.NODE_TLS_REJECT_UNAUTHORIZED = before;
  });
  expect((await guardedGet({ ...plain, url: server.baseUrl }, PROBLEMS)).ok).toBe(false);
  expect(server.requests()).toBe(0);
});

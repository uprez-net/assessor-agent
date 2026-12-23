import { afterAll } from "bun:test";
import { join } from "node:path";

/** Test-only: a loopback server that answers each path with a fixture file, and records requests. */
export interface CatalogueServer {
  readonly baseUrl: string;
  readonly origin: string;
  /** Every request as `METHOD /path?query`, with its auth headers and JSON body. */
  readonly seen: {
    readonly line: string;
    readonly authorization: string | null;
    readonly googKey: string | null;
    readonly body: unknown;
  }[];
  /** Answers `METHOD /path` (query ignored) with a fixture, a status, or a function of the body. */
  route(line: string, answer: string | number | ((body: unknown) => string | number)): void;
  reset(): void;
}

const FIXTURES = join(import.meta.dir, "fixtures", "catalogue");

export function catalogueServer(basePath = "/v1"): CatalogueServer {
  const routes = new Map<string, string | number | ((body: unknown) => string | number)>();
  const seen: CatalogueServer["seen"][number][] = [];
  const server = Bun.serve({
    hostname: "127.0.0.1",
    port: 0,
    async fetch(request) {
      const url = new URL(request.url);
      const body = request.method === "POST" ? await request.json() : undefined;
      seen.push({
        line: `${request.method} ${url.pathname}${url.search}`,
        authorization: request.headers.get("authorization"),
        googKey: request.headers.get("x-goog-api-key"),
        body,
      });
      const route = routes.get(`${request.method} ${url.pathname}`);
      const answer = typeof route === "function" ? route(body) : route;
      if (answer === undefined) return new Response("not found", { status: 404 });
      if (typeof answer === "number") return new Response("refused", { status: answer });
      return new Response(Bun.file(join(FIXTURES, answer)), {
        headers: { "content-type": "application/json" },
      });
    },
  });
  afterAll(() => server.stop(true));
  const origin = `http://127.0.0.1:${server.port ?? 0}`;
  return {
    baseUrl: `${origin}${basePath}`,
    origin,
    seen,
    route: (line, answer) => routes.set(line, answer),
    reset() {
      routes.clear();
      seen.length = 0;
    },
  };
}

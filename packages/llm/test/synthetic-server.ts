import { embeddings, type Handler, mockModelServer } from "./mock-server.ts";
import { syntheticModel } from "./synthetic-model.ts";

/**
 * A synthetic model server for the desktop app's end-to-end test (#246), run as its own process:
 *   bun packages/llm/test/synthetic-server.ts
 * It listens on 127.0.0.1 only, prints its base URL as its first line and runs until it is
 * stopped. It lists one model, answers embeddings with synthetic vectors, and answers chat with
 * the synthetic model, which cites the first evidence span it is given word for word.
 */

const SYNTHETIC_MODEL = "synthetic-model";

const reply: Handler = (request) => {
  if (request.method === "GET")
    return Response.json({ object: "list", data: [{ id: SYNTHETIC_MODEL }] });
  return new URL(request.url).pathname.endsWith("/embeddings")
    ? embeddings()(request)
    : syntheticModel(true)(request);
};

if (import.meta.main) {
  const server = mockModelServer();
  server.script(...Array.from({ length: 10_000 }, () => reply));
  process.stdout.write(`${server.baseUrl}\n`);
}

import { describe, expect, test } from "bun:test";
import {
  ApiKeyEnvVar,
  ChunkId,
  type Classification,
  MAX_EMBED_TEXTS,
  MemoryItemId,
} from "@aa/core";
import { dimensionsFor } from "#src/embed.ts";
import { connect, otherServer, PLANTED_KEY, plantedKey, setup } from "./client-fixture.ts";
import { routeHostedTo } from "./hosted-route.ts";
import { embeddings, localEndpoint, status } from "./mock-server.ts";

const TEXTS = ["Synthetic passage one.", "Synthetic passage two, longer."];

describe("embed", () => {
  test("posts the texts to /v1/embeddings for floats and returns one vector per text, in order", async () => {
    const { server, client, audit } = setup({ role: "embeddings" });
    server.script(embeddings((_text, index) => [index, 1, -1, 0.5, 0, 0, 0, 2], { shuffle: true }));
    const chunkIds = [ChunkId.generate(), ChunkId.generate()];
    const reply = await client.embed({ texts: TEXTS, context: { chunkIds } });
    if (!reply.ok) throw new Error(reply.error.message);
    expect(reply.value.vectors.map((vector) => [...vector])).toEqual([
      [0, 1, -1, 0.5, 0, 0, 0, 2],
      [1, 1, -1, 0.5, 0, 0, 0, 2],
    ]);
    expect(reply.value).toMatchObject({ serverModel: "synthetic-model-q4", promptTokens: 6 });
    const [request] = server.requests;
    expect(request?.path).toBe("/v1/embeddings");
    expect(request?.body).toEqual({
      model: "synthetic-model",
      input: TEXTS,
      encoding_format: "float",
    });
    expect(audit.events).toHaveLength(1);
    const payload = audit.events[0]?.payload;
    expect(payload).toMatchObject({
      role: "embeddings",
      operation: "embed",
      serverModel: "synthetic-model-q4",
      serverVersion: null,
      chunkIds,
      promptTokens: 6,
      completionTokens: null,
      outcome: "ok",
    });
    // Audited by size and chunk ids, never content.
    expect(JSON.stringify(audit.events)).not.toContain("Synthetic passage");
  });

  test("asks for dimensions: 512 only for a Matryoshka model at a provider that forwards it", () => {
    expect(dimensionsFor({ provider: "openai", model: "text-embedding-3-small" })).toBe(512);
    expect(dimensionsFor({ provider: "openrouter", model: "qwen/qwen3-embedding-8b" })).toBe(512);
    expect(
      dimensionsFor({ provider: "vercel-gateway", model: "google/gemini-embedding-001" }),
    ).toBe(512);
    // Gemini's OpenAI-compatible endpoint documents no `dimensions`: shortened when stored.
    expect(dimensionsFor({ provider: "gemini", model: "gemini-embedding-001" })).toBeUndefined();
    // A model not known to be Matryoshka-trained is never asked to shorten.
    expect(dimensionsFor({ provider: "openai", model: "text-embedding-ada-002" })).toBeUndefined();
    expect(dimensionsFor({ provider: "llama-cpp", model: "qwen3-embedding-0.6b" })).toBeUndefined();
  });

  test("names the memory items whose text it embeds, only when the caller gives them", async () => {
    const { server, client, audit } = setup({ role: "embeddings" });
    const answer = () => embeddings(() => [1, 0, 0, 0, 0, 0, 0, 0]);
    server.script(answer(), answer());
    const memoryItemIds = [MemoryItemId.generate(), MemoryItemId.generate()];
    expect((await client.embed({ texts: TEXTS, context: { memoryItemIds } })).ok).toBe(true);
    expect((await client.embed({ texts: TEXTS })).ok).toBe(true);
    expect(audit.events[0]?.payload).toMatchObject({ chunkIds: [], memoryItemIds });
    expect(audit.events[1]?.payload).not.toHaveProperty("memoryItemIds");
  });

  test("refuses no texts, an empty text or more than one batch before anything is sent", async () => {
    const { server, client, audit } = setup({ role: "embeddings" });
    const batches = [[], [""], Array<string>(MAX_EMBED_TEXTS + 1).fill("x")];
    for (const texts of batches) {
      expect(await client.embed({ texts })).toMatchObject({
        ok: false,
        error: { code: "USER_INVALID_ARGUMENT" },
      });
    }
    expect(server.requests).toEqual([]);
    expect(audit.events).toEqual([]);
  });

  test("refuses a provider with no embeddings endpoint without contacting it", async () => {
    const server = otherServer();
    const { client } = setup({
      role: "embeddings",
      endpoint: { ...localEndpoint(server.baseUrl), provider: "anthropic" },
    });
    expect(await client.embed({ texts: TEXTS })).toMatchObject({
      ok: false,
      error: { code: "USER_INVALID_ARGUMENT" },
    });
    expect(server.requests).toEqual([]);
  });

  test("a reply that does not match the texts is an invalid reply, recorded and not retried", async () => {
    const odd = [
      embeddings((_t, index) => (index === 0 ? [1, 2] : [1, 2, 3])),
      () => Response.json({ data: [{ index: 0, embedding: [1, 2] }], model: "m" }),
      () =>
        Response.json({
          data: [
            { index: 0, embedding: ["x"] },
            { index: 0, embedding: [1] },
          ],
        }),
    ];
    for (const handler of odd) {
      const { server, client, outcomes } = setup({ role: "embeddings" });
      server.script(handler);
      expect(await client.embed({ texts: TEXTS })).toMatchObject({
        ok: false,
        error: { code: "INTERNAL_MODEL_REPLY_INVALID" },
      });
      expect(outcomes()).toEqual(["invalid_reply"]);
    }
  });

  test("a reply with no model, usage or index (as Gemini sends it) is read in the order sent", async () => {
    const { server, client, outcomes } = setup({ role: "embeddings" });
    const data = TEXTS.map((_text, position) => ({
      object: "embedding",
      embedding: [position, 1],
    }));
    server.script(() => Response.json({ object: "list", data }));
    const reply = await client.embed({ texts: TEXTS });
    if (!reply.ok) throw new Error(reply.error.message);
    expect(reply.value.vectors.map((vector) => [...vector])).toEqual([
      [0, 1],
      [1, 1],
    ]);
    expect(outcomes()).toEqual(["ok"]);
  });

  test("an unusable reply names the embeddings model and what was wrong, never the values", async () => {
    const cases: [() => Response, string][] = [
      [
        () => Response.json({ data: [{ index: 0, embedding: [1, 2] }] }),
        "1 embeddings came back for 2 texts",
      ],
      [
        () =>
          Response.json({
            data: [
              { index: 0, embedding: "c3ludGhldGlj" },
              { index: 1, embedding: [1] },
            ],
          }),
        "data.0.embedding",
      ],
      [() => Response.json({ error: { message: "synthetic-secret-text" } }), "data: "],
    ];
    for (const [handler, problem] of cases) {
      const { server, client } = setup({ role: "embeddings" });
      server.script(handler);
      const reply = await client.embed({ texts: TEXTS });
      if (reply.ok) throw new Error("an unusable reply was accepted");
      expect(reply.error.message).toStartWith("The embeddings model server's reply");
      expect(reply.error.message).toContain(problem);
      expect(reply.error.message).not.toContain("c3ludGhldGlj");
      expect(reply.error.message).not.toContain("synthetic-secret-text");
    }
  });

  test("5xx is retried by the same policy as chat, and the key goes only in the header", async () => {
    const { server, client, outcomes, retry } = setup({ role: "embeddings", apiKey: plantedKey() });
    server.script(status(503), embeddings());
    const reply = await client.embed({ texts: TEXTS });
    expect(reply.ok).toBe(true);
    expect(server.requests).toHaveLength(2);
    expect(retry.waits).toHaveLength(1);
    expect(outcomes()).toEqual(["ok"]);
    expect(server.requests[1]?.headers.authorization).toBe(`Bearer ${PLANTED_KEY}`);
    expect(JSON.stringify(server.requests[1]?.body)).not.toContain(PLANTED_KEY);
  });

  test("an endpoint the allow-list refuses is never contacted, and the refusal is audited", async () => {
    const { server, client, outcomes } = setup({
      role: "embeddings",
      env: { HTTP_PROXY: "http://proxy.invalid:3128" },
    });
    const reply = await client.embed({ texts: TEXTS });
    expect(reply).toMatchObject({ ok: false, error: { code: "SECURITY_ENDPOINT_NOT_ALLOWED" } });
    expect(server.requests).toEqual([]);
    expect(outcomes()).toEqual(["refused"]);
  });

  test.each(["OS", "P", "S", "TS"] satisfies Classification[])(
    "a hosted embeddings model is refused for %s even with --allow-hosted, never contacted, and audited",
    async (classification) => {
      const route = routeHostedTo(otherServer());
      const endpoint = {
        provider: "openai" as const,
        baseUrl: "https://api.openai.com/v1",
        model: "text-embedding-3-small",
        apiKey: { from: "env" as const, variable: ApiKeyEnvVar.parse("OPENAI_API_KEY") },
      };
      const { client, audit, outcomes } = connect(endpoint, {
        role: "embeddings",
        apiKey: plantedKey(),
        policy: { classification, allowHosted: true, insecureLan: false },
      });
      const reply = await client.embed({ texts: TEXTS });
      expect(reply).toMatchObject({
        ok: false,
        error: { code: "SECURITY_HOSTED_PROVIDER_REFUSED" },
      });
      expect(route.asked).toEqual([]);
      expect(outcomes()).toEqual(["refused"]);
      expect(audit.events[0]?.payload).toMatchObject({ role: "embeddings", operation: "embed" });
    },
  );
});

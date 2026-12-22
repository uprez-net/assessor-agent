import { describe, expect, test } from "bun:test";
import { ChunkId, promptVersion } from "@aa/core";
import { z } from "zod";
import { otherServer, PLANTED_KEY, plantedKey, setup, USER } from "./client-fixture.ts";
import { completion, hang, localEndpoint, status } from "./mock-server.ts";

const Verdict = z.strictObject({
  outcome: z.enum(["Effective", "Ineffective"]),
  spans: z.array(z.string()).min(1),
});
const GOOD = JSON.stringify({ outcome: "Effective", spans: ["span-1"] });

describe("chat", () => {
  test("sends a chat completion with the spec's defaults and maps the reply", async () => {
    const { server, client, audit } = setup();
    server.script(completion("Synthetic answer."));
    const reply = await client.chat({ messages: USER });
    expect(reply).toEqual({
      ok: true,
      value: {
        content: "Synthetic answer.",
        toolCalls: [],
        finishReason: "stop",
        promptTokens: 12,
        completionTokens: 5,
      },
    });
    const [request] = server.requests;
    expect(request?.path).toBe("/v1/chat/completions");
    expect(request?.body).toEqual({
      model: "synthetic-model",
      messages: USER,
      max_tokens: 4096,
      temperature: 0,
      seed: 0,
      stream: false,
    });
    expect(audit.events).toHaveLength(1);
  });

  test("offers tools as JSON Schema and returns the model's tool calls", async () => {
    const { server, client } = setup();
    const call = { id: "call-1", name: "search_evidence", arguments: '{"query":"patching"}' };
    server.script(completion(null, { toolCalls: [call] }));
    const input = z.strictObject({ query: z.string() });
    const reply = await client.chat({
      messages: [...USER, { role: "tool", toolCallId: "call-0", content: "quoted data" }],
      tools: [{ name: "search_evidence", description: "Search the evidence.", input }],
    });
    expect(reply).toMatchObject({
      ok: true,
      value: { toolCalls: [call], finishReason: "tool_calls" },
    });
    const body = server.requests[0]?.body as { tools: unknown; messages: unknown[] };
    expect(body.tools).toEqual([
      {
        type: "function",
        function: {
          name: "search_evidence",
          description: "Search the evidence.",
          parameters: z.toJSONSchema(input, { io: "input" }),
        },
      },
    ]);
    expect(body.messages[1]).toEqual({
      role: "tool",
      tool_call_id: "call-0",
      content: "quoted data",
    });
  });

  test("sends the API key only as the bearer header, and no client metadata headers", async () => {
    const { server, client } = setup({ apiKey: plantedKey() });
    server.script(completion("ok"));
    expect((await client.chat({ messages: USER })).ok).toBe(true);
    const headers = server.requests[0]?.headers ?? {};
    expect(headers.authorization).toBe(`Bearer ${PLANTED_KEY}`);
    expect(Object.keys(headers).filter((name) => /stainless|openai/i.test(name))).toEqual([]);
  });

  test("sends no authorization header when there is no key", async () => {
    const { server, client } = setup();
    server.script(completion("ok"));
    await client.chat({ messages: USER });
    expect(server.requests[0]?.headers.authorization).toBeUndefined();
  });

  test("ignores the openai client's OPENAI_* environment variables", async () => {
    const decoy = otherServer();
    const saved = { ...process.env };
    Object.assign(process.env, {
      OPENAI_BASE_URL: decoy.baseUrl,
      OPENAI_API_KEY: PLANTED_KEY,
      OPENAI_ORG_ID: "org-synthetic",
      OPENAI_CUSTOM_HEADERS: "x-leak: synthetic",
      OPENAI_LOG: "debug",
    });
    try {
      const { server, client } = setup();
      server.script(completion("ok"));
      expect((await client.chat({ messages: USER })).ok).toBe(true);
      const headers = server.requests[0]?.headers ?? {};
      expect(headers["x-leak"]).toBeUndefined();
      expect(headers["openai-organization"]).toBeUndefined();
      expect(headers.authorization).toBeUndefined();
      expect(decoy.requests).toHaveLength(0);
    } finally {
      for (const name of Object.keys(process.env)) if (!(name in saved)) delete process.env[name];
    }
  });
});

describe("structured output", () => {
  test("asks for a json_schema reply and parses it with the zod schema", async () => {
    const { server, client } = setup();
    server.script(completion(GOOD));
    const reply = await client.chat({ messages: USER, schema: Verdict });
    expect(reply).toMatchObject({
      ok: true,
      value: { output: { outcome: "Effective", spans: ["span-1"] } },
    });
    const body = server.requests[0]?.body as { response_format: unknown };
    expect(body.response_format).toEqual({
      type: "json_schema",
      json_schema: {
        name: "output",
        schema: z.toJSONSchema(Verdict, { io: "input" }),
        strict: true,
      },
    });
  });

  test("a reply that fails the schema gets one repair turn", async () => {
    const { server, client, audit, outcomes } = setup();
    const bad = JSON.stringify({ outcome: "Probably fine", spans: [] });
    server.script(completion(bad), completion(GOOD));
    const reply = await client.chat({ messages: USER, schema: Verdict });
    expect(reply).toMatchObject({ ok: true, value: { output: { outcome: "Effective" } } });
    const repair = server.requests[1]?.body as { messages: { role: string; content: string }[] };
    expect(repair.messages.slice(0, 2)).toEqual([...USER, { role: "assistant", content: bad }]);
    expect(repair.messages[2]?.role).toBe("user");
    expect(repair.messages[2]?.content).toContain("outcome");
    expect(outcomes()).toEqual(["invalid_reply", "ok"]);
    expect(audit.events.map((event) => event.payload)).toMatchObject([
      { repair: false },
      { repair: true },
    ]);
  });

  test("a second failure is recorded and returned as an invalid reply", async () => {
    const { server, client, outcomes } = setup();
    server.script(completion("not json"), completion('{"outcome":"Effective"}'), completion(GOOD));
    const reply = await client.chat({ messages: USER, schema: Verdict });
    expect(reply).toMatchObject({ ok: false, error: { code: "INTERNAL_MODEL_REPLY_INVALID" } });
    expect(server.requests).toHaveLength(2);
    expect(outcomes()).toEqual(["invalid_reply", "invalid_reply"]);
  });

  test("a schema JSON Schema cannot express is refused before any request", async () => {
    const { server, client, audit } = setup();
    const schema = z.strictObject({ amount: z.bigint() });
    const reply = await client.chat({ messages: USER, schema });
    expect(reply).toMatchObject({ ok: false, error: { code: "INTERNAL_UNEXPECTED" } });
    expect(server.requests).toHaveLength(0);
    expect(audit.events).toHaveLength(0);
  });
});

describe("retries and failures", () => {
  test("retries a 5xx up to 3 tries with jittered backoff", async () => {
    const { server, client, retry, audit } = setup();
    server.script(status(503), status(500), completion("ok"));
    expect((await client.chat({ messages: USER })).ok).toBe(true);
    expect(retry.waits).toEqual([50, 100]);
    expect(audit.events[0]?.payload).toMatchObject({ attempts: 3, outcome: "ok" });
  });

  test("gives up after 3 tries", async () => {
    const { server, client, outcomes } = setup();
    server.script(status(502), status(502), status(502), completion("never"));
    const reply = await client.chat({ messages: USER });
    expect(reply).toMatchObject({ ok: false, error: { code: "INTERNAL_MODEL_UNAVAILABLE" } });
    expect(server.requests).toHaveLength(3);
    expect(outcomes()).toEqual(["http_error"]);
  });

  test.each([
    [400, "INTERNAL_MODEL_UNAVAILABLE"],
    [401, "USER_INVALID_ARGUMENT"],
    [402, "USER_INVALID_ARGUMENT"],
    [403, "USER_INVALID_ARGUMENT"],
    [404, "USER_NOT_FOUND"],
  ])("does not retry HTTP %d, reported as %s", async (code, expected) => {
    const { server, client, outcomes } = setup();
    server.script(status(code), completion("never"));
    const reply = await client.chat({ messages: USER });
    expect(reply).toMatchObject({ ok: false, error: { code: expected } });
    expect(reply.ok || reply.error.message.includes(String(code))).toBe(true);
    expect(server.requests).toHaveLength(1);
    expect(outcomes()).toEqual(["http_error"]);
  });

  test("retries HTTP 429 no sooner than its Retry-After in seconds (#266)", async () => {
    const { server, client, retry, audit } = setup();
    server.script(status(429, { "retry-after": "2" }), completion("ok"));
    expect((await client.chat({ messages: USER })).ok).toBe(true);
    expect(retry.waits).toEqual([2000]);
    expect(audit.events[0]?.payload).toMatchObject({ attempts: 2, outcome: "ok" });
  });

  test("reads Retry-After as an HTTP date, and backs off as usual without one", async () => {
    const { server, client, retry } = setup();
    const soon = new Date(Date.now() + 5_000).toUTCString();
    server.script(status(429, { "retry-after": soon }), status(429), completion("ok"));
    expect((await client.chat({ messages: USER })).ok).toBe(true);
    expect(retry.waits[0]).toBeGreaterThan(3_000);
    expect(retry.waits[0]).toBeLessThanOrEqual(5_000);
    expect(retry.waits[1]).toBe(100);
  });

  test("a 429 that asks to wait over a minute fails at once, saying how long", async () => {
    const { server, client } = setup();
    server.script(status(429, { "retry-after": "600" }), completion("never"));
    const reply = await client.chat({ messages: USER });
    expect(reply).toMatchObject({ ok: false, error: { code: "INTERNAL_MODEL_UNAVAILABLE" } });
    expect(!reply.ok && reply.error.message).toContain("600 s");
    expect(server.requests).toHaveLength(1);
  });

  test("gives up on a 429 that persists after 3 tries", async () => {
    const { server, client, outcomes } = setup();
    server.script(status(429), status(429), status(429), completion("never"));
    const reply = await client.chat({ messages: USER });
    expect(!reply.ok && reply.error.message).toContain("HTTP 429");
    expect(server.requests).toHaveLength(3);
    expect(outcomes()).toEqual(["http_error"]);
  });

  test("retries a connection error, then reports the server unreachable", async () => {
    const { server, client, retry, audit } = setup();
    server.stop();
    const reply = await client.chat({ messages: USER });
    expect(reply).toMatchObject({ ok: false, error: { code: "INTERNAL_MODEL_UNAVAILABLE" } });
    expect(retry.waits).toHaveLength(2);
    expect(audit.events[0]?.payload).toMatchObject({ attempts: 3, outcome: "connection_error" });
  });

  test("a timeout is reported, not retried", async () => {
    const { server, client, outcomes } = setup({ timeoutMs: 50 });
    server.script(hang());
    const reply = await client.chat({ messages: USER });
    expect(reply).toMatchObject({ ok: false, error: { code: "INTERNAL_MODEL_UNAVAILABLE" } });
    expect(server.requests).toHaveLength(1);
    expect(outcomes()).toEqual(["timeout"]);
  });

  test("the caller's signal cancels the call", async () => {
    const { server, client, outcomes } = setup();
    server.script(hang());
    const controller = new AbortController();
    const pending = client.chat({ messages: USER, signal: controller.signal });
    setTimeout(() => controller.abort(), 20);
    expect(await pending).toMatchObject({ ok: false, error: { code: "USER_CANCELLED" } });
    expect(outcomes()).toEqual(["cancelled"]);
  });

  test("a reply in the wrong shape is an invalid reply", async () => {
    const { server, client, outcomes } = setup();
    server.script(() => Response.json({ choices: [] }));
    const reply = await client.chat({ messages: USER });
    expect(reply).toMatchObject({ ok: false, error: { code: "INTERNAL_MODEL_REPLY_INVALID" } });
    expect(outcomes()).toEqual(["invalid_reply"]);
  });

  test("one model request at a time by default (SR-9)", async () => {
    const { server, client } = setup();
    const slow = () => Bun.sleep(20).then(() => completion("ok")(new Request("http://x")));
    server.script(slow, slow, slow);
    const replies = await Promise.all([1, 2, 3].map(() => client.chat({ messages: USER })));
    expect(replies.every((reply) => reply.ok)).toBe(true);
    expect(server.peakConcurrency()).toBe(1);
  });

  test("a model's recorded facts cap the reply and drop what it does not take (A4, #266)", async () => {
    const { server } = setup();
    const facts = { maxOutputTokens: 1000, supportsSeed: false, supportsTemperature: false };
    const { client } = setup({ endpoint: { ...localEndpoint(server.baseUrl), facts } });
    server.script(completion("ok"), completion("ok"));
    expect((await client.chat({ messages: USER, maxTokens: 32_768 })).ok).toBe(true);
    expect((await client.chat({ messages: USER, maxTokens: 500 })).ok).toBe(true);
    const [first, second] = server.requests.map((r) => r.body as Record<string, unknown>);
    expect(first).toMatchObject({ max_tokens: 1000 });
    expect(second).toMatchObject({ max_tokens: 500 });
    expect(first).not.toHaveProperty("seed");
    expect(first).not.toHaveProperty("temperature");
  });

  test("--parallel N lets N model requests run at once, and no more (P9)", async () => {
    const { server, client } = setup({ parallel: 2 });
    const slow = () => Bun.sleep(40).then(() => completion("ok")(new Request("http://x")));
    server.script(slow, slow, slow, slow);
    const replies = await Promise.all([1, 2, 3, 4].map(() => client.chat({ messages: USER })));
    expect(replies.every((reply) => reply.ok)).toBe(true);
    expect(server.peakConcurrency()).toBe(2);
  });
});

describe("audit", () => {
  test("records the call by size, chunk ids and token counts, never content or key", async () => {
    const { server, client, audit } = setup({ apiKey: plantedKey() });
    server.script(completion("Synthetic reply text."));
    const chunkIds = [ChunkId.generate(), ChunkId.generate()];
    const version = promptVersion("propose@3");
    if (!version.ok) throw new Error("synthetic prompt version refused");
    const context = { promptVersion: version.value, chunkIds };
    await client.chat({ messages: [{ role: "user", content: "Synthetic prompt text." }], context });
    const [event] = audit.events;
    expect(event).toMatchObject({
      action: "model.called",
      payload: {
        role: "chat",
        operation: "chat",
        provider: "llama-cpp",
        host: `127.0.0.1:${server.port}`,
        model: "synthetic-model",
        serverModel: "synthetic-model-q4",
        serverVersion: "b4242-synthetic",
        promptVersion: "propose@3",
        chunkIds,
        repair: false,
        attempts: 1,
        promptTokens: 12,
        completionTokens: 5,
        outcome: "ok",
      },
    });
    const payload = event?.payload as { requestBytes: number; responseBytes: number };
    expect(payload.requestBytes).toBeGreaterThan(0);
    expect(payload.responseBytes).toBeGreaterThan(0);
    const text = JSON.stringify(audit.events);
    for (const secret of [PLANTED_KEY, "Synthetic prompt text.", "Synthetic reply text."]) {
      expect(text).not.toContain(secret);
    }
  });

  test("odd server-reported text is recorded as null", async () => {
    const { server, client, audit } = setup();
    server.script(completion("ok", { model: "bad\nmodel", fingerprint: "x".repeat(500) }));
    await client.chat({ messages: USER });
    expect(audit.events[0]?.payload).toMatchObject({ serverModel: null, serverVersion: null });
  });

  test("a failed audit append fails the call", async () => {
    const refused = { code: "SECURITY_TAMPER_DETECTED", message: "synthetic" } as const;
    const { server, client } = setup({ audit: async () => ({ ok: false, error: refused }) });
    server.script(completion("ok"));
    expect(await client.chat({ messages: USER })).toEqual({ ok: false, error: refused });
  });
});

describe("endpoint", () => {
  test("the client keeps a frozen copy, so a caller's change mid-call alters nothing (N13)", async () => {
    const { server } = setup();
    const endpoint = localEndpoint(server.baseUrl);
    const { client, audit } = setup({ endpoint });
    server.script(() => {
      endpoint.model = "has space";
      endpoint.baseUrl = "http://127.0.0.2:1/v1";
      return completion("ok")(new Request(server.baseUrl));
    }, completion("again"));
    expect((await client.chat({ messages: USER })).ok).toBe(true);
    expect((await client.chat({ messages: USER })).ok).toBe(true);
    expect(server.requests.map((request) => (request.body as { model: string }).model)).toEqual([
      "synthetic-model",
      "synthetic-model",
    ]);
    for (const event of audit.events) {
      expect(event.payload).toMatchObject({
        model: "synthetic-model",
        host: `127.0.0.1:${server.port}`,
      });
    }
  });

  test("an endpoint ModelEndpoint does not accept is refused when the client is made", () => {
    const { server } = setup();
    const bad = [
      { ...localEndpoint(server.baseUrl), model: "has space" },
      { ...localEndpoint(server.baseUrl), provider: "local" as never },
      { ...localEndpoint(server.baseUrl), baseUrl: "ftp://127.0.0.1/v1" },
    ];
    for (const endpoint of bad) {
      expect(() => setup({ endpoint })).toThrow("synthetic client refused");
    }
  });
});

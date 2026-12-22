import { describe, expect, test } from "bun:test";
import {
  type Classification,
  EXIT_CODE,
  exitCodeFor,
  type ModelEndpoint,
  type ModelProvider,
} from "@aa/core";
import { z } from "zod";
import { allowEndpoint, type EndpointPolicy } from "#src/allow-list.ts";
import { PROVIDER_REGISTRY, providerProfile } from "#src/provider-registry.ts";
import { guardedFetch, newMeter } from "#src/transport.ts";
import { PLANTED_KEY, plantedKey, setup, USER } from "./client-fixture.ts";
import { completion, localEndpoint, routeHostedTo, streamed } from "./mock-server.ts";

const HOSTED_OK: EndpointPolicy = { classification: "NC", allowHosted: true, insecureLan: false };

/** Every provider id with its endpoint for the contract tests. */
const PROVIDERS: readonly (readonly [ModelProvider, string])[] = [
  ["openai", "https://api.openai.com/v1"],
  ["anthropic", "https://api.anthropic.com/v1/"],
  ["gemini", "https://generativelanguage.googleapis.com/v1beta/openai/"],
  ["openrouter", "https://openrouter.ai/api/v1"],
  ["vercel-gateway", "https://ai-gateway.vercel.sh/v1"],
  ["openai-compatible", "https://api.groq.com/openai/v1"],
];

const hostedEndpoint = (provider: ModelProvider, baseUrl: string): ModelEndpoint => ({
  provider,
  baseUrl,
  model: provider === "vercel-gateway" ? "synthetic/model-1.5" : "synthetic-model",
  apiKey: { from: "env", variable: "SYNTHETIC_KEY" as never },
});

/** A client for a hosted provider, its requests routed to a local mock server. */
function hosted(provider: ModelProvider, baseUrl: string, policy: EndpointPolicy = HOSTED_OK) {
  const fixture = setup({
    endpoint: hostedEndpoint(provider, baseUrl),
    apiKey: plantedKey(),
    policy,
  });
  return { ...fixture, route: routeHostedTo(fixture.server) };
}

const Verdict = z.strictObject({ outcome: z.enum(["Effective", "Not effective"]) });
const GOOD = '{"outcome":"Effective"}';
const chatUrl = (baseUrl: string) =>
  `${baseUrl.endsWith("/") ? baseUrl : `${baseUrl}/`}chat/completions`;

describe.each(PROVIDERS)("provider %s", (provider, baseUrl) => {
  const profile = providerProfile(provider);

  test("a chat request goes to the provider's base URL in the provider's request shape", async () => {
    const { server, client, route, audit } = hosted(provider, baseUrl);
    server.script(completion("ok"));
    const reply = await client.chat({ messages: USER, maxTokens: 64 });
    expect(reply).toMatchObject({ ok: true, value: { content: "ok" } });
    expect(route.asked).toEqual([chatUrl(baseUrl)]);
    const sent = server.requests[0];
    expect(sent?.headers.authorization).toBe(`Bearer ${PLANTED_KEY}`);
    const body = sent?.body as Record<string, unknown>;
    expect(body[profile.maxTokensField]).toBe(64);
    const otherField =
      profile.maxTokensField === "max_tokens" ? "max_completion_tokens" : "max_tokens";
    expect(body).not.toHaveProperty(otherField);
    expect("seed" in body).toBe(profile.seed);
    expect("temperature" in body).toBe(profile.temperature);
    if (profile.temperature) expect(body.temperature).toBe(0);
    expect(audit.events[0]?.payload).toMatchObject({
      provider,
      host: new URL(baseUrl).host,
      outcome: "ok",
    });
  });

  test("structured output uses json_schema only where the provider honours it", async () => {
    const { server, client } = hosted(provider, baseUrl);
    server.script(completion(GOOD));
    const reply = await client.chat({ messages: USER, schema: Verdict });
    expect(reply).toMatchObject({ ok: true, value: { output: { outcome: "Effective" } } });
    const body = server.requests[0]?.body as { messages: { role: string; content: string }[] };
    expect("response_format" in body).toBe(profile.jsonSchema);
    const [first] = body.messages;
    expect(first?.role === "system" && first.content.includes("JSON Schema")).toBe(
      !profile.jsonSchema,
    );
  });

  test("a stream carries the same request shape", async () => {
    const { server, client } = hosted(provider, baseUrl);
    server.script(streamed(["Synthetic ", "answer."]));
    const text: string[] = [];
    let last: string | undefined;
    for await (const event of client.stream({ messages: USER })) {
      if (event.type === "delta") text.push(event.text);
      last = event.type;
    }
    expect(text.join("")).toBe("Synthetic answer.");
    expect(last).toBe("done");
    const body = server.requests[0]?.body as Record<string, unknown>;
    expect(body.stream).toBe(true);
    expect(server.requests[0]?.headers.authorization).toBe(`Bearer ${PLANTED_KEY}`);
    expect("seed" in body).toBe(profile.seed);
  });

  test.each(["OS", "P", "S", "TS"] as Classification[])(
    "is refused with exit 2 for a %s engagement, before any request",
    async (classification) => {
      const { server, client, route, outcomes } = hosted(provider, baseUrl, {
        ...HOSTED_OK,
        classification,
      });
      const reply = await client.chat({ messages: USER });
      expect(reply.ok).toBe(false);
      if (!reply.ok) expect(exitCodeFor(reply.error.code)).toBe(EXIT_CODE.security);
      expect(route.asked).toEqual([]);
      expect(server.requests).toHaveLength(0);
      expect(outcomes()).toEqual(["refused"]);
    },
  );

  test("a request for any other host is refused before it is sent", async () => {
    const { server, route } = hosted(provider, baseUrl);
    const allowed = allowEndpoint(HOSTED_OK, { provider, baseUrl }, {}, true);
    if (!allowed.ok) throw new Error("synthetic endpoint refused");
    const meter = newMeter();
    const send = guardedFetch(allowed.value, plantedKey(), profile.auth, meter);
    for (const url of ["https://attacker.example/v1/chat/completions", `${server.baseUrl}/x`]) {
      await expect(send(url, { method: "POST", body: "{}" })).rejects.toThrow();
      expect(meter.refusal?.code).toBe("SECURITY_ENDPOINT_NOT_ALLOWED");
    }
    expect(route.asked).toEqual([]);
    expect(server.requests).toHaveLength(0);
  });
});

describe("pinned providers", () => {
  const pinned = PROVIDERS.filter(([id]) => PROVIDER_REGISTRY[id].base.kind === "pinned");

  test.each(pinned)("%s is refused at any other path or host", async (provider, baseUrl) => {
    const origin = new URL(baseUrl).origin;
    for (const other of [`${origin}/v2`, `${origin}/`, "https://gateway.example/v1"]) {
      const { server, client, route } = hosted(provider, other);
      const reply = await client.chat({ messages: USER });
      expect(reply).toMatchObject({ ok: false, error: { code: "SECURITY_ENDPOINT_NOT_ALLOWED" } });
      expect(route.asked).toEqual([]);
      expect(server.requests).toHaveLength(0);
    }
  });

  test("a hosted provider is refused without --allow-hosted", async () => {
    const { server, client } = hosted("openai", "https://api.openai.com/v1", {
      ...HOSTED_OK,
      allowHosted: false,
    });
    const reply = await client.chat({ messages: USER });
    expect(reply).toMatchObject({ ok: false, error: { code: "SECURITY_HOSTED_PROVIDER_REFUSED" } });
    expect(server.requests).toHaveLength(0);
  });
});

describe.each(["llama-cpp", "ollama", "vllm"] as const)("local server %s", (provider) => {
  test("sends the whole OpenAI request shape to the configured address", async () => {
    const { server } = setup();
    const { client } = setup({ endpoint: { ...localEndpoint(server.baseUrl), provider } });
    server.script(completion(GOOD));
    expect((await client.chat({ messages: USER, schema: Verdict })).ok).toBe(true);
    const body = server.requests[0]?.body as Record<string, unknown>;
    expect(body).toMatchObject({ max_tokens: 4096, seed: 0, temperature: 0 });
    expect(body.response_format).toMatchObject({ type: "json_schema" });
    expect(server.requests[0]?.headers.authorization).toBeUndefined();
  });
});

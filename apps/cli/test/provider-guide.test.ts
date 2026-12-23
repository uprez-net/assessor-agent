import { describe, expect, test } from "bun:test";
import { resolve } from "node:path";
import {
  type AaError,
  exitCodeFor,
  ModelEndpoint,
  ModelProvider,
  memoryKeyStore,
  type Result,
} from "@aa/core";
import {
  allowEndpoint,
  checkEmbeddingsProvider,
  checkHostedEndpoint,
  createLlmClient,
  PROVIDER_REGISTRY,
  type ProviderProfile,
  resolveApiKey,
} from "@aa/llm";

/**
 * The provider setup guide (A1-T6) documents what the code does, so it is checked against the
 * code: the provider table against `PROVIDER_REGISTRY`, and the refusals it quotes against the
 * messages and exit codes the checks really give.
 */
const REPO_ROOT = resolve(import.meta.dir, "..", "..", "..");
const read = (path: string) => Bun.file(resolve(REPO_ROOT, path)).text();
const guide = await read("docs/providers.md");

/** The cells of the provider table row for `id`, or undefined when the guide has none. */
function rowOf(id: ModelProvider): string[] | undefined {
  const rows = guide.split("\n").filter((line) => line.startsWith(`| \`${id}\` |`));
  expect(rows).toHaveLength(1);
  return rows[0]
    ?.split("|")
    .slice(1, -1)
    .map((cell) => cell.trim());
}

const yesNo = (value: boolean) => (value ? "yes" : "no");
const EMBEDDINGS: Record<ProviderProfile["embeddings"], string> = {
  yes: "yes",
  no: "no",
  if_offered: "if the server offers it",
};

/** A chat call to a loopback port nothing listens on: the could-not-connect refusal. */
async function unreachable(): Promise<Result<unknown>> {
  const client = createLlmClient({
    endpoint: {
      provider: "llama-cpp",
      baseUrl: "http://127.0.0.1:9/v1",
      model: "m",
      apiKey: { from: "none" },
    } as never,
    apiKey: null,
    policy: { classification: "P", allowHosted: false, insecureLan: false },
    audit: async () => ({ ok: true, value: undefined }),
    env: {},
    retry: { tries: 1, baseDelayMs: 0, sleep: async () => {}, random: () => 0 },
  });
  if (!client.ok) return client;
  return client.value.chat({ messages: [{ role: "user", content: "Synthetic?" }] });
}

describe("docs/providers.md", () => {
  test("the README links to it", async () => {
    expect(await read("README.md")).toContain("(docs/providers.md)");
  });

  test("has one table row per provider id, matching the registry", () => {
    for (const id of ModelProvider.options) {
      const profile = PROVIDER_REGISTRY[id];
      const [, base, key, embeddings, jsonSchema, seed, temperature] = rowOf(id) ?? [];
      if (profile.base.kind !== "user") {
        const note = profile.base.kind === "pinned" ? "(fixed)" : "(default, changeable)";
        expect(base).toBe(`\`${profile.base.url}\` ${note}`);
      }
      if (profile.keyVariable === null) expect(key).toStartWith("none");
      else expect(key).toBe(`\`${profile.keyVariable}\``);
      expect(embeddings).toBe(EMBEDDINGS[profile.embeddings]);
      expect(jsonSchema).toBe(yesNo(profile.jsonSchema));
      expect(seed).toBe(yesNo(profile.seed));
      expect(temperature).toBe(yesNo(profile.temperature));
    }
  });

  test("quotes each refusal with the message and exit code the checks give", async () => {
    const openai = { provider: "openai", baseUrl: "https://example.com/v1" } as const;
    const policy = { classification: "NC", allowHosted: true, insecureLan: false } as const;
    const lan = { provider: "vllm", baseUrl: "http://192.168.1.20:8000/v1" } as const;
    const local = { provider: "llama-cpp", baseUrl: "http://127.0.0.1:9/v1" } as const;
    const proxy = { HTTPS_PROXY: "http://proxy.example:3128" };
    const keyed = (apiKey: unknown) =>
      ModelEndpoint.parse({
        provider: "openai",
        baseUrl: "https://api.openai.com/v1/",
        model: "m",
        apiKey,
      });
    const refusals: Result<unknown>[] = [
      checkHostedEndpoint({ classification: "OS", allowHosted: true }, "https://api.openai.com/v1"),
      checkHostedEndpoint({ classification: "NC", allowHosted: false }, "https://10.example/v1"),
      checkHostedEndpoint({ classification: "NC", allowHosted: true }, "http://gw.example/v1"),
      allowEndpoint(policy, openai, {}),
      allowEndpoint(policy, lan, {}),
      allowEndpoint(policy, local, proxy),
      checkEmbeddingsProvider("anthropic"),
      // The key lookups (#128): a named variable unset, an empty keychain, no keychain at all.
      await resolveApiKey(keyed({ from: "env", variable: "SYNTHETIC_UNSET_KEY" }), {
        keyStore: memoryKeyStore(),
        env: {},
      }),
      await resolveApiKey(keyed({ from: "keychain" }), { keyStore: memoryKeyStore(), env: {} }),
      await resolveApiKey(keyed({ from: "keychain" }), {
        keyStore: memoryKeyStore({ available: false }),
        env: {},
      }),
      await unreachable(),
    ];
    for (const refusal of refusals) {
      expect(refusal.ok).toBe(false);
      const error = (refusal as { error: AaError }).error;
      expect(guide).toContain(`| ${error.message} | ${exitCodeFor(error.code)} |`);
    }
  });

  test("states the NC-only rule and that subscription logins are not supported", () => {
    expect(guide).toContain("**NC engagements only.**");
    expect(guide).toMatch(
      /refuses a hosted endpoint for an engagement classified OS[\s\S]*exit code 2/,
    );
    expect(guide).toContain("## Subscription logins are not supported");
  });
});

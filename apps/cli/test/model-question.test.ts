import { afterEach, beforeEach, describe, expect, test } from "bun:test";
import { ModelEndpointUrl, type ModelInfo } from "@aa/core";
import { type MockModelServer, mockModelServer } from "@aa/llm/testing";
import { askModel, type ModelQuestion } from "#src/model/model-question.ts";
import { type Listing, modelChoice } from "#src/model/offered.ts";
import { nonInteractivePrompter } from "#src/prompt/prompter.ts";
import { scriptedPrompter } from "./engagement-support.ts";

/**
 * The model question (#265, #267): the models a provider lists for the role, picked from a list
 * with Other… to type a name; a failed listing falls back to a typed name with the reason; the
 * hosted gate's refusal is returned as it is. Every listing goes to a mock server on 127.0.0.1.
 */
let server: MockModelServer;
beforeEach(() => {
  server = mockModelServer();
});
afterEach(() => server.stop());

const LIST = {
  object: "list",
  data: [
    {
      id: "qwen3-30b-q4.gguf",
      object: "model",
      meta: { n_ctx_train: 40_960, n_params: 30_532_122_624, size: 18_556_686_336 },
    },
  ],
};
const PROPS = { default_generation_settings: { n_ctx: 16_384 }, total_slots: 4 };
const TS_LOCAL = { classification: "TS", allowHosted: false, insecureLan: false } as const;

function question(answers: (string | boolean)[], baseUrl = server.baseUrl) {
  const prompter = scriptedPrompter(answers);
  const lines: string[] = [];
  const asked: ModelQuestion = {
    endpoint: { provider: "llama-cpp", baseUrl: ModelEndpointUrl.parse(baseUrl) },
    apiKey: null,
    prompter,
    warn: (line) => void lines.push(line),
  };
  return { asked, prompter, lines };
}
const chat: Listing = { role: "chat", policy: TS_LOCAL, env: {} };

describe("askModel", () => {
  test("offers the listed models and records the picked one's facts and its server's slots", async () => {
    server.script(
      () => Response.json(LIST),
      () => Response.json(PROPS),
    );
    const { asked, prompter } = question(["qwen3-30b-q4.gguf"]);
    const picked = await askModel(asked, undefined, chat);
    expect(prompter.asked).toEqual(["Model (1 offered)"]);
    expect(picked).toEqual({
      ok: true,
      value: {
        name: "qwen3-30b-q4.gguf",
        // The running context is the server's own n_ctx, not the model's training length.
        facts: { contextWindow: 16_384, serverSlots: 4 },
      },
    });
  });

  test("Other… takes a typed name; one the list lacks is kept, with a warning", async () => {
    server.script(
      () => Response.json(LIST),
      () => Response.json(PROPS),
    );
    const { asked, lines } = question(["\u0001other", "synthetic-unlisted"]);
    const picked = await askModel(asked, undefined, chat);
    expect(picked).toEqual({ ok: true, value: { name: "synthetic-unlisted", facts: undefined } });
    expect(lines.join("")).toContain("synthetic-unlisted is not among the models");
  });

  test("a list that cannot be read says why, and the name is typed", async () => {
    const { asked, prompter, lines } = question(["synthetic-typed"], "http://127.0.0.1:9/v1");
    const picked = await askModel(asked, undefined, chat);
    expect(prompter.asked).toEqual(["Model name"]);
    expect(picked).toEqual({ ok: true, value: { name: "synthetic-typed" } });
    expect(lines.join("")).toContain("the models could not be listed");
  });

  test("a hosted listing on a classified engagement is refused with exit 2, nothing asked", async () => {
    const { asked, prompter } = question([], "https://api.openai.com/v1");
    const listing: Listing = {
      role: "chat",
      policy: { ...TS_LOCAL, classification: "P" },
      env: {},
    };
    const refused = await askModel(
      { ...asked, endpoint: { ...asked.endpoint, provider: "openai" } },
      undefined,
      listing,
    );
    expect(refused.ok ? null : refused.error.code).toBe("SECURITY_HOSTED_PROVIDER_REFUSED");
    expect(prompter.asked).toEqual([]);
    expect(server.requests).toEqual([]);
  });

  test("a named model is kept as given, and with no terminal one must be named", async () => {
    const { asked } = question([]);
    const named = { name: "synthetic-named" };
    expect(await askModel(asked, named, chat)).toEqual({ ok: true, value: named });
    const headless = { ...asked, prompter: nonInteractivePrompter };
    const refused = await askModel(headless, undefined, chat);
    expect(refused.ok ? null : refused.error.message).toContain("--model is required");
    expect(server.requests).toEqual([]);
  });
});

describe("modelChoice", () => {
  const model: ModelInfo = {
    id: "qwen3:8b",
    kind: "reasoning",
    source: "listed",
    contextWindow: 131_072,
    parameters: "8.2B",
    quantisation: "Q4_K_M",
    sizeBytes: 5_200_000_000,
    loaded: true,
  };

  test("badges the kind and a loaded model; the hint holds context, size and use", () => {
    expect(modelChoice(model, "qwen3:8b")).toEqual({
      value: "qwen3:8b",
      label: "qwen3:8b",
      badges: ["reasoning", "loaded"],
      hint: "131k context · 8.2B · Q4_K_M · 4.8 GB · in use",
    });
    expect(modelChoice({ id: "bare", kind: "chat", source: "inferred" })).toEqual({
      value: "bare",
      label: "bare",
      badges: ["chat"],
    });
  });
});

import { describe, expect, test } from "bun:test";
import fc from "fast-check";
import { z } from "zod";
import { REPLY_CUT_OFF, REPLY_EMPTY, REPLY_OFF_SCHEMA } from "#src/failure.ts";
import { unfenced } from "#src/structured.ts";
import { setup, USER } from "./client-fixture.ts";
import { completion } from "./mock-server.ts";

const Verdict = z.strictObject({
  outcome: z.enum(["Effective", "Ineffective"]),
  spans: z.array(z.string()).min(1),
});
const GOOD = JSON.stringify({ outcome: "Effective", spans: ["span-1"] });

describe("a structured reply that cannot be used says why", () => {
  test("a reply cut off at the length limit fails at once, with no repair turn", async () => {
    const { server, client, outcomes } = setup({}, "openai-compatible");
    server.script(completion('{"outcome":"Eff', { finishReason: "length" }), completion(GOOD));
    const reply = await client.chat({ messages: USER, schema: Verdict });
    expect(reply).toEqual({ ok: false, error: REPLY_CUT_OFF });
    expect(server.requests).toHaveLength(1);
    expect(outcomes()).toEqual(["invalid_reply"]);
  });

  test("a repair turn cut off at the length limit is named as such", async () => {
    const { server, client } = setup({}, "openai-compatible");
    server.script(completion("not json"), completion("{", { finishReason: "length" }));
    const reply = await client.chat({ messages: USER, schema: Verdict });
    expect(reply).toEqual({ ok: false, error: REPLY_CUT_OFF });
  });

  test("two empty replies are named as replies with no text", async () => {
    const { server, client } = setup({}, "openai-compatible");
    server.script(completion(null), completion("  "));
    const reply = await client.chat({ messages: USER, schema: Verdict });
    expect(reply).toEqual({ ok: false, error: REPLY_EMPTY });
    expect(server.requests).toHaveLength(2);
  });

  test("two replies off the schema are named as such, with the field that was wrong", async () => {
    const { server, client } = setup({}, "openai-compatible");
    server.script(completion("not json"), completion('{"outcome":"Effective"}'));
    const reply = await client.chat({ messages: USER, schema: Verdict });
    if (reply.ok) throw new Error("expected a failure");
    expect(reply.error.code).toBe(REPLY_OFF_SCHEMA.code);
    expect(reply.error.message.startsWith(REPLY_OFF_SCHEMA.message)).toBe(true);
    expect(reply.error.message).toContain("spans:");
    expect(reply.error.message).not.toContain("Effective");
  });

  test("an unknown field is named by kind only, never by the key the reply sent", async () => {
    const { server, client } = setup({}, "openai-compatible");
    const extra = JSON.stringify({
      outcome: "Effective",
      spans: ["span-1"],
      SYNTHETIC_CANARY: true,
    });
    server.script(completion(extra), completion(extra));
    const reply = await client.chat({ messages: USER, schema: Verdict });
    if (reply.ok) throw new Error("expected a failure");
    expect(reply.error.message).toContain("the reply: has fields the schema does not allow");
    expect(reply.error.message).not.toContain("SYNTHETIC_CANARY");
  });

  test("a path segment that is not a field name is hidden", async () => {
    const Named = z.strictObject({ values: z.record(z.string(), z.number()) });
    const { server, client } = setup({}, "openai-compatible");
    const bad = JSON.stringify({ values: { "Logs are kept for seven years": "x" } });
    server.script(completion(bad), completion(bad));
    const reply = await client.chat({ messages: USER, schema: Named });
    if (reply.ok) throw new Error("expected a failure");
    expect(reply.error.message).toContain("values.…: wrong type");
    expect(reply.error.message).not.toContain("seven");
  });

  test("a second reply that is not JSON at all keeps the plain reason", async () => {
    const { server, client } = setup({}, "openai-compatible");
    server.script(completion("not json"), completion("still not json"));
    const reply = await client.chat({ messages: USER, schema: Verdict });
    expect(reply).toMatchObject({ ok: false, error: { code: REPLY_OFF_SCHEMA.code } });
    if (!reply.ok) expect(reply.error.message).not.toContain("still");
  });

  test("no reason holds the model's words", () => {
    for (const error of [REPLY_CUT_OFF, REPLY_EMPTY, REPLY_OFF_SCHEMA]) {
      expect(error.code).toBe("INTERNAL_MODEL_REPLY_INVALID");
      expect(error.message).not.toContain("Eff");
    }
  });
});

describe("a reasoning model's thinking left in the reply text", () => {
  test("is dropped before the reply is parsed", async () => {
    const { server, client } = setup({}, "openai-compatible");
    server.script(completion(`<think>Weigh the evidence first.</think>\n${GOOD}`));
    const reply = await client.chat({ messages: USER, schema: Verdict });
    expect(reply).toMatchObject({ ok: true, value: { output: { outcome: "Effective" } } });
    expect(server.requests).toHaveLength(1);
  });

  test("is dropped before a code fence too, and only when it leads", () => {
    expect(unfenced(`<think>x</think>\n\`\`\`json\n${GOOD}\n\`\`\``)).toBe(GOOD);
    expect(unfenced(`${GOOD}<think>x</think>`)).toBe(`${GOOD}<think>x</think>`);
  });

  test("property: any leading thinking block is dropped", () => {
    const thinking = fc.string().filter((text) => !text.includes("</think>"));
    fc.assert(
      fc.property(thinking, (text) => {
        expect(unfenced(`<think>${text}</think>${GOOD}`)).toBe(GOOD);
      }),
    );
  });
});

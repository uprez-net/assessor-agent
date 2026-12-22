import { describe, expect, test } from "bun:test";
import { ok } from "@aa/core";
import { assessControl, PROPOSE_PROMPT } from "#src/index.ts";
import { CONFIG, fixtureLoop, GOOD, ISM, POLICY } from "./support.ts";

/**
 * A chunk's context header reaches the model as span metadata (#272, propose@2), and a quote is
 * still checked against the span's text alone: words of the header are no evidence.
 */
const CONTEXT = "File: policies/session.docx | Section: Session lock > Timeout";

function withContext(turns: Parameters<typeof fixtureLoop>[0]) {
  const world = fixtureLoop(turns, { tools: false });
  const search = world.loop.sources.search;
  const sources = {
    ...world.loop.sources,
    search: async (text: string, limit: number) => {
      const hits = await search(text, limit);
      return hits.ok
        ? ok(
            hits.value.map((hit) =>
              hit.chunk.id === CONFIG.id ? { ...hit, context: CONTEXT } : hit,
            ),
          )
        : hits;
    },
  };
  return { ...world, loop: { ...world.loop, sources } };
}

describe("span metadata", () => {
  test("the model gets each span's context header beside its text, under propose@2", async () => {
    const world = withContext([{ draft: GOOD }]);
    expect((await assessControl(world.loop, ISM)).ok).toBe(true);
    const user = world.model.requests[0]?.messages[1];
    const data = JSON.parse(user?.role === "user" ? user.content : "{}");
    expect(data.evidence).toEqual([
      { spanId: CONFIG.id, file: expect.any(String), context: CONTEXT, text: CONFIG.text },
      { spanId: POLICY.id, file: expect.any(String), text: POLICY.text },
    ]);
    expect(world.recorded[0]?.promptVersion).toBe(PROPOSE_PROMPT.version);
  });

  test("a quote copied from the context header, not the text, fails the guards", async () => {
    const fromHeader = {
      ...GOOD,
      citations: [{ chunkId: CONFIG.id, quote: "Section: Session lock > Timeout" }],
    };
    const world = withContext([{ draft: fromHeader }, { draft: fromHeader }]);
    expect((await assessControl(world.loop, ISM)).ok).toBe(true);
    const [proposal] = world.recorded;
    expect(proposal?.status).not.toBe("proposed");
    expect(proposal?.citations ?? []).toEqual([]);
  });
});

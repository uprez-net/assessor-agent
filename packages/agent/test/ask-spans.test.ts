import { describe, expect, test } from "bun:test";
import { type Chunk, ChunkId, EvidenceFileId, ok } from "@aa/core";
import type { GuardEvidence } from "@aa/guards";
import { askSpans, checkSpanCitations } from "#src/ask-spans.ts";

/**
 * Spans for a question (#273, A7): overlapping neighbours of one file are one passage, a passage
 * cut mid-sentence gets the next chunk, and a citation of a passage is verified in one stored
 * chunk, never across the join.
 */
const FILE = EvidenceFileId.generate();
const OVERLAP = "Backups are copied offsite every night at 02:00 and kept for ninety days.";
const chunk = (text: string, lineStart: number): Chunk => ({
  id: ChunkId.generate(),
  fileId: FILE,
  text,
  lineStart,
  lineEnd: lineStart + 1,
  tokens: 10,
});
const FIRST = chunk(`The backup standard applies to every server. ${OVERLAP}`, 1);
const SECOND = chunk(`${OVERLAP} Restores are tested every quarter by the operations team`, 2);
const THIRD = chunk("and recorded in the change register.", 3);
const OTHER = { ...chunk("Unrelated text in another file.", 1), fileId: EvidenceFileId.generate() };
const ORDER = [FIRST, SECOND, THIRD];

/** Evidence over one file's chunks in order, and one chunk of another file. */
const evidence: GuardEvidence = {
  chunk: async (id) => ok([...ORDER, OTHER].find((c) => c.id === id) ?? null),
  before: async (c) => ok(ORDER[ORDER.findIndex((o) => o.id === c.id) - 1] ?? null),
  after: async (c) => {
    const at = ORDER.findIndex((o) => o.id === c.id);
    return ok(at < 0 ? null : (ORDER[at + 1] ?? null));
  },
  kindOf: () => undefined,
};
const hit = (c: Chunk, context?: string) => ({ chunk: c, ...(context && { context }) });

describe("askSpans", () => {
  test("joins overlapping neighbours into one passage, the overlap given once", async () => {
    const spans = await askSpans([hit(SECOND, "File: b.md"), hit(OTHER), hit(FIRST)], evidence);
    if (!spans.ok) throw new Error(spans.error.message);
    const [passage, other] = spans.value;
    expect(passage?.members.map((m) => m.id)).toEqual([FIRST.id, SECOND.id, THIRD.id]);
    expect(passage?.chunk.text.split(OVERLAP)).toHaveLength(2);
    expect(passage?.chunk.text.endsWith("change register.")).toBe(true);
    expect(passage?.chunk).toMatchObject({ id: FIRST.id, lineStart: 1, lineEnd: 4 });
    expect(passage?.context).toBe("File: b.md");
    expect(other?.members).toEqual([OTHER]);
  });

  test("a chunk that ends a sentence is not extended, and the budget counts passages", async () => {
    const spans = await askSpans([hit(OTHER), hit(FIRST)], evidence, 1);
    if (!spans.ok) throw new Error(spans.error.message);
    expect(spans.value.map((span) => span.members)).toEqual([[OTHER]]);
  });
});

describe("askSpans across a hit that bridges two passages", () => {
  const BRIDGE = "Restores are tested every quarter by the operations team.";
  const A = chunk(`The backup standard applies to every server. ${OVERLAP}`, 1);
  const B = chunk(`${OVERLAP} ${BRIDGE}`, 2);
  const C = chunk(`${BRIDGE} Results are recorded in the change register.`, 3);
  const CHAIN = [A, B, C];
  const chained: GuardEvidence = {
    ...evidence,
    before: async (c) => ok(CHAIN[CHAIN.findIndex((o) => o.id === c.id) - 1] ?? null),
    after: async (c) => {
      const at = CHAIN.findIndex((o) => o.id === c.id);
      return ok(at < 0 ? null : (CHAIN[at + 1] ?? null));
    },
  };

  test("joins both passages into one, which frees a slot for the next hit", async () => {
    const spans = await askSpans([hit(A), hit(C), hit(B), hit(OTHER)], chained, 2);
    if (!spans.ok) throw new Error(spans.error.message);
    expect(spans.value.map((span) => span.members.map((m) => m.id))).toEqual([
      [A.id, B.id, C.id],
      [OTHER.id],
    ]);
  });
});

describe("checkSpanCitations", () => {
  test("verifies a quote in the member that holds it, and refuses one across the join", async () => {
    const spans = await askSpans([hit(FIRST), hit(SECOND)], evidence);
    if (!spans.ok) throw new Error(spans.error.message);
    const byId = new Map(spans.value.map((span) => [span.chunk.id as string, span]));
    const claims = [
      { chunkId: FIRST.id, quote: "Restores are tested every quarter" },
      { chunkId: FIRST.id, quote: "by the operations team and recorded in the change register" },
    ];
    const checks = await checkSpanCitations(claims, byId, evidence);
    if (!checks.ok) throw new Error(checks.error.message);
    const [inSecond, across] = checks.value;
    expect(inSecond).toMatchObject({ status: "verified", chunk: { id: SECOND.id } });
    expect(across?.status).toBe("unmatched");
  });
});

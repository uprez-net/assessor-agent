import { describe, expect, test } from "bun:test";
import {
  type AaErrorCode,
  aaError,
  ChunkId,
  currentDecisions,
  err,
  PromptVersion,
  type Proposal,
  ProposalId,
} from "@aa/core";
import { DECISIONS_TABLE, PROPOSALS_TABLE } from "@aa/store";
import { errorCode, scanForCanaries, unwrap } from "@aa/store/testing";
import { listDecisions, listMemory, recordDecision, recordProposal } from "#src/index.ts";
import { memoryWorld } from "./support.ts";

/** Synthetic proposals and reasons only (guardrail 6). */
const SPAN = { chunkId: ChunkId.generate(), start: 0, end: 12, quote: "Screens lock" };
const REASON = "Canaryp5t5decisionreason: the screenshot predates the change.";
const ASSESSOR = "Canaryp5t5assessorname";

const proposal = (over: Partial<Proposal> = {}): Proposal => ({
  id: ProposalId.generate(),
  ismId: "ISM-0428",
  status: "proposed",
  outcome: "Effective",
  evidenceQuality: "Good",
  rationale: "The configuration shows the lock.",
  citations: [SPAN],
  guards: [],
  tools: [],
  memoryItemIds: [],
  model: "synthetic-model",
  promptVersion: PromptVersion.parse("propose@1"),
  createdAt: "2026-12-16T09:00:00Z",
  ...over,
});

async function withProposal(over: Partial<Proposal> = {}) {
  const world = await memoryWorld();
  const stored = proposal(over);
  unwrap(await world.store.insert(PROPOSALS_TABLE, stored));
  return { ...world, proposal: stored };
}

describe("recordDecision (P5-T5, FR-30, FR-31)", () => {
  test("an accept keeps the proposal's outcome, stores a decision and a memory item, audited", async () => {
    const { context, store, events, proposal: p } = await withProposal();
    const { decision, item } = unwrap(
      await recordDecision(context, {
        proposalId: p.id,
        ismId: p.ismId,
        action: "accept",
        assessor: ASSESSOR,
      }),
    );
    expect(decision).toMatchObject({
      proposalId: p.id,
      ismId: "ISM-0428",
      action: "accept",
      outcome: "Effective",
      assessor: ASSESSOR,
      at: "2026-12-16T09:30:00Z",
    });
    expect(decision.rationale).toBeUndefined();
    expect(item).toMatchObject({
      kind: "decision",
      text: "Accepted: Effective",
      ismIds: ["ISM-0428"],
      spans: [SPAN],
      decision: { action: "accept", outcome: "Effective" },
    });
    expect(unwrap(await store.get(DECISIONS_TABLE, decision.id))).toEqual(decision);
    expect(unwrap(await listMemory(store))).toEqual([item]);
    expect(events).toEqual([
      {
        action: "decision.recorded",
        payload: {
          decisionId: decision.id,
          proposalId: p.id,
          ismId: "ISM-0428",
          action: "accept",
          outcome: "Effective",
        },
      },
      { action: "memory.added", payload: { id: item.id, kind: "decision" } },
    ]);
  });

  test("a decision on a proposal that a newer one replaced is refused, and nothing recorded", async () => {
    const { context, store, events, proposal: old } = await withProposal();
    const newer = proposal({ outcome: "Ineffective" });
    unwrap(await store.insert(PROPOSALS_TABLE, newer));
    const on = { ismId: old.ismId, assessor: ASSESSOR };
    const edit = { ...on, action: "edit", outcome: "Effective", reason: REASON } as const;
    const accept = { ...on, action: "accept" } as const;
    for (const stale of [
      { ...accept, proposalId: old.id },
      { ...edit, proposalId: old.id },
      edit,
    ]) {
      expect(errorCode(await recordDecision(context, stale))).toBe("USER_CONFLICT");
    }
    expect(events).toEqual([]);
    expect(unwrap(await listDecisions(store))).toEqual([]);
    const { decision } = unwrap(await recordDecision(context, { ...accept, proposalId: newer.id }));
    expect(decision.outcome).toBe("Ineffective");
  });

  test("a proposal made while a decision is recorded is stored after it, not under it", async () => {
    const { context, store, proposal: old } = await withProposal();
    const newer = proposal({ outcome: "Ineffective" });
    let made: ReturnType<typeof recordProposal> | undefined;
    const during: string[] = [];
    const audit: typeof context.audit = async (event) => {
      made ??= recordProposal(store, newer);
      await Promise.race([made, Bun.sleep(50)]);
      during.push(...unwrap(await store.list(PROPOSALS_TABLE)).map(({ id }) => id));
      return context.audit(event);
    };
    const accept = { ismId: old.ismId, assessor: ASSESSOR, action: "accept" } as const;
    unwrap(await recordDecision({ ...context, audit }, { ...accept, proposalId: old.id }));
    expect(new Set(during)).toEqual(new Set([old.id]));
    expect((await made)?.ok).toBe(true);
    expect(unwrap(await store.list(PROPOSALS_TABLE))).toHaveLength(2);
    expect(errorCode(await recordDecision(context, { ...accept, proposalId: old.id }))).toBe(
      "USER_CONFLICT",
    );
  });

  test("a newer proposal with no outcome replaces the one before it, unless it failed", async () => {
    const { context, store, proposal: p } = await withProposal();
    const accept = {
      ismId: p.ismId,
      proposalId: p.id,
      assessor: ASSESSOR,
      action: "accept",
    } as const;
    const none = { outcome: undefined, evidenceQuality: undefined };
    const failed = proposal({ ...none, status: "failed", rationale: undefined, citations: [] });
    unwrap(await store.insert(PROPOSALS_TABLE, failed));
    unwrap(await recordDecision(context, accept));
    // Its rationale says why the older one may no longer stand, so the assessor must see it.
    unwrap(await store.insert(PROPOSALS_TABLE, proposal({ ...none, status: "needs-assessor" })));
    expect(errorCode(await recordDecision(context, accept))).toBe("USER_CONFLICT");
  });

  test("an edit or a reject sets the assessor's outcome; the newest decision counts", async () => {
    const { context, store, proposal: p } = await withProposal();
    const base = { proposalId: p.id, ismId: p.ismId, assessor: ASSESSOR };
    const edit = unwrap(
      await recordDecision(context, {
        ...base,
        action: "edit",
        outcome: "Ineffective",
        reason: "Synthetic: the tickets show six weeks.",
      }),
    );
    const reject = unwrap(
      await recordDecision(context, {
        ...base,
        action: "reject",
        outcome: "Not assessed",
        reason: `  ${REASON}  `,
      }),
    );
    expect(reject.decision.rationale).toBe(REASON);
    expect(reject.item.text).toBe(REASON);
    const alone = unwrap(
      await recordDecision(context, {
        ismId: "ISM-1173",
        action: "edit",
        outcome: "Not applicable",
        reason: "Synthetic: the system has no wireless network.",
        assessor: ASSESSOR,
      }),
    );
    expect(alone.decision.proposalId).toBeUndefined();
    expect(alone.item.spans).toEqual([]);
    const all = unwrap(await listDecisions(store));
    expect(all).toEqual([edit.decision, reject.decision, alone.decision]);
    expect(currentDecisions(all)).toEqual([reject.decision, alone.decision]);
  });

  test("refuses invalid actions and changes nothing", async () => {
    const { context, store, events, proposal: p } = await withProposal();
    const base = { proposalId: p.id, ismId: p.ismId, assessor: ASSESSOR };
    const refusals: [Parameters<typeof recordDecision>[1], AaErrorCode][] = [
      [{ ...base, action: "reject", outcome: "Not assessed" }, "USER_INVALID_ARGUMENT"],
      [
        { ...base, action: "reject", outcome: "Not assessed", reason: "  " },
        "USER_INVALID_ARGUMENT",
      ],
      [{ ...base, action: "reject", reason: REASON }, "USER_INVALID_ARGUMENT"],
      [{ ...base, action: "edit" }, "USER_INVALID_ARGUMENT"],
      // Every outcome needs a written justification (#172): an edit must say why too.
      [{ ...base, action: "edit", outcome: "Ineffective" }, "USER_INVALID_ARGUMENT"],
      [{ ...base, action: "edit", outcome: "Ineffective", reason: " " }, "USER_INVALID_ARGUMENT"],
      [{ ...base, action: "accept", outcome: "Ineffective" }, "USER_INVALID_ARGUMENT"],
      [{ ...base, action: "accept", proposalId: undefined }, "USER_INVALID_ARGUMENT"],
      [{ ...base, action: "accept", proposalId: ProposalId.generate() }, "USER_NOT_FOUND"],
      [{ ...base, action: "accept", ismId: "ISM-9999" }, "USER_INVALID_ARGUMENT"],
      [{ ...base, action: "accept", assessor: " " }, "USER_INVALID_ARGUMENT"],
    ];
    for (const [action, code] of refusals) {
      expect(errorCode(await recordDecision(context, action))).toBe(code);
    }
    expect(events).toEqual([]);
    expect(unwrap(await listDecisions(store))).toEqual([]);
    expect(unwrap(await listMemory(store))).toEqual([]);
  });

  test("refuses to accept a proposal with no outcome", async () => {
    const { context, proposal: p } = await withProposal({
      status: "failed",
      outcome: undefined,
      rationale: undefined,
    });
    const accept = { proposalId: p.id, ismId: p.ismId, action: "accept" as const };
    expect(errorCode(await recordDecision(context, { ...accept, assessor: ASSESSOR }))).toBe(
      "USER_INVALID_ARGUMENT",
    );
  });

  test("a failed audit stores nothing", async () => {
    const { context, store, proposal: p } = await withProposal();
    const failing = { ...context, audit: async () => err(aaError("INTERNAL_IO", "synthetic")) };
    const accept = { proposalId: p.id, ismId: p.ismId, action: "accept" as const };
    expect(errorCode(await recordDecision(failing, { ...accept, assessor: ASSESSOR }))).toBe(
      "INTERNAL_IO",
    );
    expect(unwrap(await listDecisions(store))).toEqual([]);
    expect(unwrap(await listMemory(store))).toEqual([]);
  });

  test("the reason and the assessor's name are nowhere on disk in clear", async () => {
    const { context, store, root, proposal: p } = await withProposal();
    const action = { proposalId: p.id, ismId: p.ismId, assessor: ASSESSOR, reason: REASON };
    unwrap(await recordDecision(context, { ...action, action: "reject", outcome: "Not assessed" }));
    unwrap(store.checkpoint());
    const canaries = [REASON.split(":")[0] as string, ASSESSOR];
    expect((await scanForCanaries(root, canaries)).hits).toEqual([]);
    unwrap(await store.close());
    expect((await scanForCanaries(root, canaries)).hits).toEqual([]);
  });
});

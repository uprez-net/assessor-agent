import { z } from "zod";
import { plaintextAtRest } from "#src/at-rest.ts";
import { MemoryItemId, ProposalId } from "#src/ids.ts";
import { PromptVersion } from "#src/ports/llm.ts";
import { AssessmentOutcome, EvidenceQuality } from "#src/schemas/assessment.ts";
import { newestPerControl } from "#src/schemas/decision.ts";
import { IsmId } from "#src/schemas/ism.ts";
import { MAX_MEMORY_LINKS } from "#src/schemas/memory.ts";
import { ModelName } from "#src/schemas/model-provider.ts";
import { GuardResult, MAX_CITATIONS, ProposalDraft, Span } from "#src/schemas/proposal.ts";
import { IsoInstant } from "#src/schemas/records.ts";

/**
 * The agent loop (BUILD-SPEC, Agent loop; P5-T3, FR-20 to FR-22, FR-31): for each control it
 * gathers, proposes, verifies and records. What it records is a `Proposal`, the one record every
 * later step reads (`aa map`, `aa gaps`, `aa ask`, the review screen, the controls matrix and the
 * report draft). It is never an outcome: only an assessor's decision on it sets one (principle P4).
 */

/**
 * How the loop ended for one control: a proposal that passed every guard, one that still failed
 * a guard after the one retry (left for the assessor), or no proposal at all (a model error).
 */
export const ProposalStatus = z.enum(["proposed", "needs-assessor", "failed"]);
export type ProposalStatus = z.infer<typeof ProposalStatus>;

/** The two tries a proposal gets: the first, and one retry after a guard fails. */
export const PROPOSAL_ATTEMPTS = [1, 2] as const;

/** One guard's verdict on one attempt at a proposal, with its message when it failed. */
export const GuardCheck = GuardResult.extend({ attempt: z.int().min(1).max(2) });
export type GuardCheck = z.infer<typeof GuardCheck>;

/** The read-only tools the model may call while it proposes (BUILD-SPEC, Agent loop, Propose). */
export const AgentToolName = z.enum([
  "search_evidence",
  "read_span",
  "list_files",
  "get_control",
  "get_rule_results",
  "get_memory",
]);
export type AgentToolName = z.infer<typeof AgentToolName>;

/** The most tool calls the model may make for one control, over both attempts. */
export const MAX_TOOL_CALLS = 6;

/**
 * The decision record: what the loop recorded for one control (BUILD-SPEC Appendix A `Proposal`).
 * `outcome`, `evidenceQuality` and `rationale` are the model's last draft; an outcome or quality
 * outside the IRAP words is left out (the guards said so), and a `failed` control has none.
 * `citations` are only the spans the guards verified as support, each the chunk's own text, so a
 * made-up quote is never kept. `guards` holds every guard's verdict on every attempt. `tools` are
 * the tool calls the model made, in order, and `memoryItemIds` the memory it was shown. Every
 * field but the id is sealed at rest. An assessor's decision refers to it by `id`.
 */
export const Proposal = z
  .strictObject({
    id: plaintextAtRest(ProposalId),
    ismId: IsmId,
    status: ProposalStatus,
    outcome: AssessmentOutcome.optional(),
    evidenceQuality: EvidenceQuality.optional(),
    rationale: ProposalDraft.shape.rationale.optional(),
    citations: z.array(Span).max(MAX_CITATIONS),
    guards: z.array(GuardCheck),
    tools: z.array(AgentToolName).max(MAX_TOOL_CALLS),
    memoryItemIds: z.array(MemoryItemId).max(MAX_MEMORY_LINKS),
    model: ModelName,
    promptVersion: PromptVersion,
    createdAt: IsoInstant,
  })
  .refine(
    (p) => p.status !== "failed" || (p.outcome === undefined && p.rationale === undefined),
    "a failed control has no draft",
  )
  .refine(
    (p) => p.status !== "proposed" || p.outcome !== undefined,
    "a proposal that passed its guards has an outcome",
  );
export type Proposal = z.infer<typeof Proposal>;

/**
 * Each control's current proposal, sorted by ISM id: its newest, leaving out one that failed when
 * there is another. A failed model call holds nothing, so it replaces nothing. One that needs the
 * assessor does, even with no outcome: its rationale and citations say why the older one may no
 * longer stand.
 */
export function currentProposals<T extends Pick<Proposal, "id" | "ismId" | "status">>(
  proposals: readonly T[],
): T[] {
  const drafted = proposals.filter(({ status }) => status !== "failed");
  const has = new Set(drafted.map(({ ismId }) => ismId));
  return newestPerControl([...drafted, ...proposals.filter(({ ismId }) => !has.has(ismId))]);
}

/** How many controls a run left without a proposal because it was stopped early (#302). */
export const NotAssessed = z.int().positive();

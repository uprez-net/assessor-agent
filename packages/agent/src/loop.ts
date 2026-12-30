import type { AuditLog } from "@aa/audit";
import {
  type AaError,
  AssessmentOutcome,
  type AuditEvent,
  aaError,
  type ClockPort,
  type Control,
  EvidenceQuality,
  err,
  type IsmId,
  isCancelled,
  type LlmMessage,
  type LlmPort,
  MAX_MEMORY_LINKS,
  type ModelName,
  mapInOrder,
  ok,
  Proposal,
  ProposalId,
  parallelOf,
  type Result,
} from "@aa/core";
import { PROPOSE_PROMPT } from "#src/prompts.ts";
import { type Proposed, proposeAndVerify } from "#src/propose.ts";
import { sentTracker } from "#src/sent.ts";
import { type AgentSources, findingsFor, placedSpanData } from "#src/sources.ts";
import { memoryData, toolBox } from "#src/tools.ts";

/**
 * The fixed agent loop (BUILD-SPEC, Agent loop; P5-T3, FR-20 to FR-22, FR-31): for each control,
 * gather (rule findings, evidence spans, memory), propose and verify (`proposeAndVerify`, with the
 * read-only tools), then record the `Proposal`. Every step is audited as the agent. The loop
 * holds no way to write but `record`, which takes a proposal: it never sets an outcome or makes a
 * decision, and only an assessor's action does (principle P4).
 */
export interface AgentLoop {
  readonly llm: LlmPort;
  readonly sources: AgentSources;
  /** The engagement's audit log, open; the loop appends as the agent. */
  readonly log: Pick<AuditLog, "append">;
  /** Stores one proposal (the wiring binds it to the store's proposals table). */
  readonly record: (proposal: Proposal) => Promise<Result<unknown>>;
  readonly clock: ClockPort;
  /** The chat model's name as configured, for the record. */
  readonly model: ModelName;
  /** Whether the model is offered the read-only tools; true by default. */
  readonly tools?: boolean;
  /**
   * Controls assessed at once (`--parallel N`, BUILD-SPEC Concurrency); 1 by default. The
   * proposals come back in the controls' order whatever order they finish in.
   */
  readonly parallel?: number;
  /**
   * Once aborted no control starts, and one whose model call is cancelled is left with no
   * proposal; the proposals already recorded stay (#302).
   */
  readonly signal?: AbortSignal | undefined;
  /** After each control: how many are done, and how many there are. */
  readonly onProgress?: ((done: number, total: number) => void) | undefined;
}

/** Evidence spans put in the prompt per control (BUILD-SPEC, model-facing context budget). */
export const SPANS_PER_CONTROL = 8;

const NO_CONTROL = aaError("USER_NOT_FOUND", "The control is not in the engagement's ISM release");
const BAD_RECORD = aaError("INTERNAL_UNEXPECTED", "The agent made a proposal that is not valid");

/** The first two messages: the versioned prompt, then the gathered material as quoted data. */
function prompt(control: Control, material: Record<string, unknown>): LlmMessage[] {
  const { ismId, topic, statement } = control;
  return [
    { role: "system", content: PROPOSE_PROMPT.text },
    {
      role: "user",
      content: JSON.stringify({ control: { ismId, topic, statement }, ...material }),
    },
  ];
}

/** The record of what proposing gave: the model's words only where the guards allow them. */
function proposalOf(loop: AgentLoop, ismId: IsmId, proposed: Proposed, extra: object) {
  const { draft } = proposed;
  const outcome = AssessmentOutcome.safeParse(draft?.outcome);
  const quality = EvidenceQuality.safeParse(draft?.evidenceQuality);
  return Proposal.safeParse({
    id: ProposalId.generate(),
    ismId,
    status: proposed.status,
    ...(outcome.success && { outcome: outcome.data }),
    ...(quality.success && { evidenceQuality: quality.data }),
    ...(draft !== undefined && { rationale: draft.rationale }),
    citations: proposed.spans,
    guards: proposed.guards,
    model: loop.model,
    promptVersion: PROPOSE_PROMPT.version,
    createdAt: loop.clock.now().toString(),
    ...extra,
  });
}

/** What the loop recorded for one control, and the model's error when it gave no draft. */
interface Assessed {
  readonly proposal: Proposal;
  readonly modelError?: AaError;
}

/**
 * Runs the loop for one control and returns what it recorded. Errors when the control is not in
 * the release, on a security refusal, or when the sources, the audit log or the store fail; a
 * model that gives no usable draft is a recorded `failed` or `needs-assessor` proposal.
 */
export async function assessControl(loop: AgentLoop, ismId: IsmId): Promise<Result<Proposal>> {
  const assessed = await assessOne(loop, ismId);
  return assessed.ok ? ok(assessed.value.proposal) : assessed;
}

async function assessOne(loop: AgentLoop, ismId: IsmId): Promise<Result<Assessed>> {
  const audit = (event: AuditEvent) => loop.log.append("agent", event);
  const { sources } = loop;
  const control = sources.control(ismId);
  if (control === undefined) return err(NO_CONTROL);

  const findings = findingsFor(sources.findings, ismId);
  const hits = await sources.search(`${control.topic} ${control.statement}`, SPANS_PER_CONTROL);
  if (!hits.ok) return hits;
  const memory = await sources.memory(control);
  if (!memory.ok) return memory;
  const chunks = hits.value.map((hit) => hit.chunk);
  const gathered = await audit({
    action: "agent.gathered",
    payload: {
      ismId,
      ruleFindings: findings.length,
      spans: chunks.length,
      memoryItems: memory.value.length,
    },
  });
  if (!gathered.ok) return gathered;

  const sent = sentTracker(PROPOSE_PROMPT.version);
  sent.add(chunks, memory.value);
  const paths = new Map(sources.files.map((file) => [file.id, file.originalPath]));
  const tools =
    loop.tools === false ? undefined : toolBox({ sources, control, paths }, sent, audit);
  const proposed = await proposeAndVerify(
    {
      llm: loop.llm,
      evidence: sources.evidence,
      context: sent.context,
      ...(tools !== undefined && { tools }),
      verified: (attempt, report) =>
        audit({
          action: "agent.verified",
          payload: {
            ismId,
            attempt,
            passed: report.passed,
            failed: report.results.flatMap((r) => (r.passed ? [] : [r.guard])),
          },
        }),
    },
    prompt(control, {
      ruleFindings: findings.map(({ ruleId, kind, subject, detail }) => ({
        ruleId,
        kind,
        subject,
        detail,
      })),
      memory: memoryData(memory.value),
      evidence: hits.value.map((hit) => placedSpanData(hit, paths)),
    }),
  );
  if (!proposed.ok) return proposed;

  const parsed = proposalOf(loop, ismId, proposed.value, {
    tools: tools?.used() ?? [],
    memoryItemIds: sent.memoryItemIds().slice(0, MAX_MEMORY_LINKS),
  });
  if (!parsed.success) return err(BAD_RECORD);
  const proposal = parsed.data;
  const recorded = await audit({
    action: "agent.proposed",
    payload: {
      proposalId: proposal.id,
      ismId,
      status: proposal.status,
      ...(proposal.outcome !== undefined && { outcome: proposal.outcome }),
      citations: proposal.citations.length,
    },
  });
  if (!recorded.ok) return recorded;
  const stored = await loop.record(proposal);
  if (!stored.ok) return stored;
  const { error } = proposed.value;
  return ok({ proposal, ...(error !== undefined && { modelError: error }) });
}

/**
 * Runs the loop for each control in order, at most `loop.parallel` model requests at a time (one
 * by default), the proposals in the controls' order; stops at an error: no control starts after
 * one, and the first in the controls' order is returned (controls already running finish and
 * stay recorded). When the model call failed for every control assessed, the failed proposals stay
 * recorded and the first model error is returned, so the command says why and exits as that
 * error does. When `loop.signal` stops the run, the proposals made are returned: fewer than the
 * controls asked for.
 */
export async function assessControls(
  loop: AgentLoop,
  ismIds: readonly IsmId[],
): Promise<Result<Proposal[]>> {
  const proposals: Proposal[] = [];
  const modelErrors: AaError[] = [];
  let failed = false;
  let done = 0;
  const stopped = () => loop.signal?.aborted === true;
  const assessed = await mapInOrder(ismIds, parallelOf(loop.parallel), async (ismId) => {
    if (failed || stopped()) return undefined;
    const one = await assessOne(loop, ismId);
    // A control the stop cut short is as if it had not started.
    if (!one.ok && isCancelled(one.error) && stopped()) return undefined;
    failed ||= !one.ok;
    done += 1;
    loop.onProgress?.(done, ismIds.length);
    return one;
  });
  for (const one of assessed) {
    // Not started, after an error (returned below) or a stop.
    if (one === undefined) continue;
    if (!one.ok) return one;
    proposals.push(one.value.proposal);
    if (one.value.modelError !== undefined) modelErrors.push(one.value.modelError);
  }
  const [first] = modelErrors;
  if (first !== undefined && modelErrors.length === proposals.length) return err(first);
  return ok(proposals);
}

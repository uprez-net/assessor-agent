import {
  type AaError,
  aaError,
  type GuardCheck,
  isCancelled,
  isSecurity,
  type LlmCallContext,
  type LlmMessage,
  type LlmPort,
  ok,
  PROPOSAL_ATTEMPTS,
  ProposalDraft,
  type ProposalStatus,
  parseJson,
  type Result,
  type Span,
} from "@aa/core";
import { type GuardEvidence, type GuardReport, guardFeedback, runGuards } from "@aa/guards";
import { unfenced } from "@aa/llm";
import type { ToolBox } from "#src/tools.ts";

/**
 * The Propose and Verify steps of the agent loop (BUILD-SPEC, Agent loop): the model drafts a
 * proposal, calling read-only tools first if it wants and the budget allows; the guards check the
 * draft; a draft that fails is retried once with the guards' messages, then left for the
 * assessor. Nothing here writes: the caller records the result. The evaluation suite runs the
 * same steps without tools.
 */

export interface ProposeStep {
  readonly llm: LlmPort;
  readonly evidence: GuardEvidence;
  /** Each model call's audit context: the prompt version and the chunks and memory sent. */
  readonly context: () => LlmCallContext;
  readonly maxTokens?: number;
  /** The read-only tools; without them each attempt is one structured call. */
  readonly tools?: ToolBox;
  /** Records the guards' verdict on each attempt (the loop audits it). */
  readonly verified?: (attempt: number, report: GuardReport) => Promise<Result<unknown>>;
}

/** How proposing ended: the last draft the guards checked, its verified spans and every verdict. */
export interface Proposed {
  readonly status: ProposalStatus;
  /** Absent only when the model gave no draft (`failed`). */
  readonly draft?: ProposalDraft;
  /** The spans of the draft's citations that the guards verified as support. */
  readonly spans: readonly Span[];
  readonly guards: readonly GuardCheck[];
  /** Why proposing ended with no draft: the model call's error (`failed` only). */
  readonly error?: AaError;
}

/**
 * The longest reply asked for, a proposal or an answer with a few citations. The JSON itself
 * takes well under 2048 tokens, but a reasoning model (GLM-5.4, Gemini's thinking models) spends
 * part of the same limit on thinking first, and at 2048 GLM-5.4 was cut off on every control.
 */
export const MAX_REPLY_TOKENS = 8192;

/** A model call that failed without ending the run. */
interface ModelFailure {
  readonly modelError: AaError;
}

const NOT_A_DRAFT = aaError("INTERNAL_MODEL_REPLY_INVALID", "The reply is not a proposal");

/** A plain reply that already is a proposal saves the structured call. */
const draftIn = (content: string | null) =>
  parseJson(ProposalDraft, unfenced(content ?? ""), () => NOT_A_DRAFT);

/**
 * One draft: tool turns (added to `messages`) while the model asks for tools and the budget
 * lasts, then the structured call. The model's error when it failed; a security refusal or a stop
 * is an error of the result, as is a tool whose sources failed.
 */
async function draftOf(
  step: ProposeStep,
  messages: LlmMessage[],
): Promise<Result<ProposalDraft | ModelFailure>> {
  const maxTokens = step.maxTokens ?? MAX_REPLY_TOKENS;
  const failed = (error: AaError) =>
    isSecurity(error) || isCancelled(error)
      ? { ok: false as const, error }
      : ok({ modelError: error });
  while (step.tools !== undefined && step.tools.remaining() > 0) {
    const reply = await step.llm.chat({
      messages,
      tools: step.tools.tools,
      maxTokens,
      context: step.context(),
    });
    if (!reply.ok) return failed(reply.error);
    if (reply.value.toolCalls.length === 0) {
      const draft = draftIn(reply.value.content);
      if (draft.ok) return draft;
      break;
    }
    messages.push({
      role: "assistant",
      content: reply.value.content,
      toolCalls: reply.value.toolCalls,
    });
    for (const call of reply.value.toolCalls) {
      const answer = await step.tools.call(call);
      if (!answer.ok) return answer;
      messages.push({ role: "tool", toolCallId: call.id, content: answer.value });
    }
  }
  const reply = await step.llm.chat({
    messages,
    schema: ProposalDraft,
    maxTokens,
    context: step.context(),
  });
  return reply.ok ? ok(reply.value.output) : failed(reply.error);
}

const retryTurn = (draft: ProposalDraft, report: GuardReport): LlmMessage[] => [
  { role: "assistant", content: JSON.stringify(draft) },
  {
    role: "user",
    content: `The proposal failed these checks:\n${guardFeedback(report)}\nReply again with a corrected proposal.`,
  },
];

/**
 * Proposes from the conversation `prompt` and verifies the draft, retrying once on a guard
 * failure. A model error ends proposing: `failed` with no draft, else `needs-assessor` with the
 * last one. Errors on a security refusal, on a stop or when the evidence cannot be read.
 */
export async function proposeAndVerify(
  step: ProposeStep,
  prompt: readonly LlmMessage[],
): Promise<Result<Proposed>> {
  const messages = [...prompt];
  const guards: GuardCheck[] = [];
  let last: { draft: ProposalDraft; report: GuardReport } | undefined;
  let modelError: AaError | undefined;
  for (const attempt of PROPOSAL_ATTEMPTS) {
    const draft = await draftOf(step, messages);
    if (!draft.ok) return draft;
    if ("modelError" in draft.value) {
      modelError = draft.value.modelError;
      break;
    }
    const report = await runGuards(draft.value, step.evidence);
    if (!report.ok) return report;
    guards.push(...report.value.results.map((result) => ({ ...result, attempt })));
    const recorded = await step.verified?.(attempt, report.value);
    if (recorded !== undefined && !recorded.ok) return recorded;
    last = { draft: draft.value, report: report.value };
    if (report.value.passed) break;
    messages.push(...retryTurn(draft.value, report.value));
  }
  if (last === undefined) {
    return ok({ status: "failed", spans: [], guards, ...(modelError && { error: modelError }) });
  }
  const { draft, report } = last;
  const status = report.passed ? "proposed" : "needs-assessor";
  return ok({ status, draft, spans: report.spans, guards });
}

/**
 * @aa/agent: the read-only tool registry, the fixed agent loop, its versioned prompts and the
 * proposals it records (P5-T3). `assessControl` runs gather, propose, verify and record for one
 * control and returns the `Proposal` it recorded; `proposeAndVerify` is the propose-verify-retry
 * step on its own (the evaluation suite runs it without tools); `engagementSources` binds what the
 * loop reads to one unlocked engagement; `answerQuestion` answers a question over the evidence
 * with verified citations (`aa ask`, P5-T4).
 */
export { ASK_REPLY_TOKENS, type AskInput, answerQuestion } from "#src/ask.ts";
export {
  type AgentLoop,
  assessControl,
  assessControls,
  SPANS_PER_CONTROL,
} from "#src/loop.ts";
export {
  ASK_PROMPT,
  ASK_PROMPTS,
  answersInParts,
  PROPOSE_PROMPT,
  PROPOSE_PROMPTS,
  parsePrompt,
  proposeReadsPlacedSpans,
  type VersionedPrompt,
} from "#src/prompts.ts";
export { type Proposed, type ProposeStep, proposeAndVerify } from "#src/propose.ts";
export { type Sent, sentTracker } from "#src/sent.ts";
export {
  type AgentSources,
  type EngagementSourcesInput,
  engagementSources,
  findingsFor,
  placedSpanData,
  spanData,
} from "#src/sources.ts";
export { AGENT_TOOLS, type ToolBox, type ToolScope, toolBox } from "#src/tools.ts";

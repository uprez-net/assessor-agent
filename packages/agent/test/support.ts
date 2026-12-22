import {
  type AaError,
  type AnswerDraft,
  type AuditActor,
  type AuditEvent,
  aaError,
  type ChatReply,
  type ChatRequest,
  type Chunk,
  ChunkId,
  type Control,
  checkAuditEvent,
  type EvidenceFile,
  EvidenceFileId,
  err,
  fixedClock,
  type LlmPort,
  type LlmToolCall,
  type MemoryItem,
  MemoryItemId,
  ok,
  type PartsDraft,
  type Proposal,
  type ProposalDraft,
  type Result,
  type RuleFinding,
  type StructuredChatRequest,
} from "@aa/core";
import type { AgentLoop } from "#src/loop.ts";
import type { AgentSources } from "#src/sources.ts";

/** Synthetic evidence and controls only (guardrail 6). */
export const ISM = "ISM-0428";

export const CONTROL: Control = {
  ismId: ISM,
  revision: 1,
  updated: "Dec-26",
  statement: "Systems lock sessions after 15 minutes of user inactivity.",
  guidance: "Session locks stop unattended access.",
  applicability: ["NC", "OS", "P", "S", "TS"],
  essentialEight: [],
  family: "Guidelines for system hardening",
  topic: "Session lock",
};

const fileId = EvidenceFileId.generate();
const chunk = (text: string): Chunk => ({ id: ChunkId.generate(), fileId, text, tokens: 9 });

export const CONFIG = chunk("All workstations lock sessions after 15 minutes of inactivity.");
export const POLICY = chunk("The policy says screens should lock when users step away.");
export const CHUNKS = [CONFIG, POLICY];

export const FILE: EvidenceFile = {
  id: fileId,
  blobId: "0193f2a0-0000-7000-8000-000000000001" as EvidenceFile["blobId"],
  sha256: "a".repeat(64),
  originalPath: "configs/workstations.txt",
  mediaType: "text/plain",
  sizeBytes: 120,
  ingestedAt: "2026-12-17T01:00:00Z",
  parseStatus: "parsed",
  label: "NC",
};

export const NOTE: MemoryItem = {
  id: MemoryItemId.generate(),
  kind: "note",
  text: "This client's lock settings are in the workstation configs, not the policy.",
  ismIds: [ISM],
  spans: [],
  createdAt: "2026-12-16T09:30:00Z",
  updatedAt: "2026-12-16T09:30:00Z",
  revision: 1,
};

export const FINDING: RuleFinding = {
  ruleId: "FR-43",
  kind: "no-evidence",
  subject: ISM,
  paths: [],
  quotes: [],
  detail: `No evidence file names ${ISM}.`,
};

/** In-memory sources over `CHUNKS`; `searches` records each search's text. */
export function fixtureSources(chunks: readonly Chunk[] = CHUNKS) {
  const searches: string[] = [];
  const byId = new Map(chunks.map((c) => [c.id as string, c]));
  const sources: AgentSources = {
    evidence: {
      chunk: async (id) => ok(byId.get(id) ?? null),
      before: async () => ok(null),
      after: async () => ok(null),
      kindOf: () => undefined,
    },
    search: async (text, limit) => {
      searches.push(text);
      return ok(chunks.slice(0, limit).map((c) => ({ chunk: c, score: 1, spans: [] })));
    },
    files: [FILE],
    control: (ismId) => (ismId === ISM ? CONTROL : undefined),
    findings: [FINDING],
    memory: async () => ok([NOTE]),
  };
  return { sources, searches };
}

export const GOOD: ProposalDraft = {
  outcome: "Effective",
  evidenceQuality: "Good",
  rationale: "The workstation configuration locks sessions after 15 minutes.",
  citations: [{ chunkId: CONFIG.id, quote: "lock sessions after 15 minutes of inactivity" }],
};

export const MADE_UP: ProposalDraft = {
  ...GOOD,
  citations: [{ chunkId: ChunkId.generate(), quote: "A quote of nothing stored here." }],
};

/** One scripted model turn: a draft (a proposal or an answer), tool calls, or an error. */
export type Turn =
  | { readonly draft: ProposalDraft | AnswerDraft | PartsDraft }
  | { readonly tools: readonly LlmToolCall[] }
  | {
      readonly error: AaError;
    };

const reply = (content: string | null, toolCalls: readonly LlmToolCall[] = []): ChatReply => ({
  content,
  toolCalls,
  finishReason: toolCalls.length > 0 ? "tool_calls" : "stop",
  promptTokens: null,
  completionTokens: null,
});

const SILENT = aaError("INTERNAL_MODEL_UNAVAILABLE", "The scripted model has no more turns");

/** A model that answers with `turns` in order; `requests` holds every request it was sent. */
export function scriptedModel(turns: readonly Turn[]) {
  const queue = [...turns];
  const requests: (ChatRequest & { schema?: unknown })[] = [];
  async function chat(
    request: ChatRequest | StructuredChatRequest<unknown>,
  ): Promise<Result<unknown>> {
    requests.push({ ...request, messages: [...request.messages] });
    const turn = queue.shift();
    if (turn === undefined) return err(SILENT);
    if ("error" in turn) return err(turn.error);
    if ("tools" in turn) return ok(reply(null, turn.tools));
    const content = JSON.stringify(turn.draft);
    return "schema" in request
      ? ok({ ...reply(content), output: request.schema.parse(turn.draft) })
      : ok(reply(content));
  }
  const unused = (): never => {
    throw new Error("the scripted model only answers chat calls");
  };
  const llm = { chat: chat as LlmPort["chat"], stream: unused, embed: unused };
  return { llm, requests };
}

let calls = 0;
/** A tool call as the model writes it. */
export const toolCall = (name: string, args: unknown = {}): LlmToolCall => ({
  id: `call-${++calls}`,
  name,
  arguments: typeof args === "string" ? args : JSON.stringify(args),
});

/** An audit log that checks each event against its schema and keeps it, in order. */
export function memoryLog() {
  const entries: { actor: AuditActor; event: AuditEvent }[] = [];
  return {
    entries,
    actions: () => entries.map((entry) => entry.event.action),
    log: {
      append: async (actor: AuditActor, event: AuditEvent) => {
        const checked = checkAuditEvent(event);
        if (!checked.ok) return checked;
        entries.push({ actor, event: checked.value });
        return ok({ entries: entries.length, head: "0".repeat(64) });
      },
    },
  };
}

/** A loop over the fixture sources with `turns`; `recorded` keeps what the record step stored. */
export function fixtureLoop(turns: readonly Turn[], options: Partial<AgentLoop> = {}) {
  const model = scriptedModel(turns);
  const { sources, searches } = fixtureSources();
  const audit = memoryLog();
  const recorded: Proposal[] = [];
  const loop: AgentLoop = {
    llm: model.llm,
    sources,
    log: audit.log,
    record: async (proposal) => {
      recorded.push(proposal);
      return ok(undefined);
    },
    clock: fixedClock("2026-12-17T02:00:00Z"),
    model: "synthetic-model",
    ...options,
  };
  return { loop, model, audit, recorded, searches };
}

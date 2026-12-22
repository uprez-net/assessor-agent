import {
  AgentToolName,
  type AuditEvent,
  aaError,
  type Chunk,
  ChunkId,
  type Control,
  type EvidenceFileId,
  IsmId,
  type LlmTool,
  type LlmToolCall,
  MAX_TOOL_CALLS,
  type MemoryItem,
  ok,
  parseJson,
  type Result,
} from "@aa/core";
import { z } from "zod";
import type { Sent } from "#src/sent.ts";
import { type AgentSources, findingsFor, placedSpanData } from "#src/sources.ts";

/**
 * The read-only tool registry (BUILD-SPEC, Agent loop and Tool rules): six tools the model may
 * call while it proposes, at most `MAX_TOOL_CALLS` times per control. Each reads `AgentSources`
 * only: none writes, runs a command or reads a file outside the engagement. Inputs are checked
 * with zod; results go back as JSON, quoted data in the next turn. Every call is audited.
 */

/** What a tool call reads for: the sources, the control being proposed for, the files' paths. */
export interface ToolScope {
  readonly sources: AgentSources;
  readonly control: Control;
  readonly paths: ReadonlyMap<EvidenceFileId, string>;
}

/** What a tool gives the model, and the chunks and memory items whose text that carries. */
interface ToolOutput {
  readonly data: unknown;
  readonly results: number;
  readonly chunks?: readonly Chunk[];
  readonly memory?: readonly MemoryItem[];
}

interface ToolSpec<I> {
  readonly description: string;
  readonly input: z.ZodType<I>;
  readonly run: (input: I, scope: ToolScope) => Promise<Result<ToolOutput>>;
}

/** Erases a tool's input type, so the registry can hold tools of different inputs. */
const tool = <I>(spec: ToolSpec<I>) => spec as unknown as ToolSpec<unknown>;

/** The most spans one `search_evidence` call returns. */
const MAX_SEARCH_SPANS = 10;

const OptionalControl = z.strictObject({ ismId: IsmId.optional() });

/** The control `ismId` names, or the one being proposed for. */
const controlOf = (input: { ismId?: string | undefined }, scope: ToolScope) =>
  input.ismId === undefined ? scope.control : scope.sources.control(input.ismId);

const spans = (
  hits: readonly { readonly chunk: Chunk; readonly context?: string | undefined }[],
  scope: ToolScope,
): ToolOutput => ({
  data: { spans: hits.map((hit) => placedSpanData(hit, scope.paths)) },
  results: hits.length,
  chunks: hits.map((hit) => hit.chunk),
});

const notFound = (what: string): ToolOutput => ({ data: { error: `No ${what}.` }, results: 0 });

const REGISTRY: Readonly<Record<AgentToolName, ToolSpec<unknown>>> = {
  search_evidence: tool({
    description: `Searches the engagement's evidence for the words of a query; returns up to ${MAX_SEARCH_SPANS} spans.`,
    input: z.strictObject({
      query: z.string().min(1).max(500),
      limit: z.int().min(1).max(MAX_SEARCH_SPANS).optional(),
    }),
    run: async ({ query, limit }, scope) => {
      const hits = await scope.sources.search(query, limit ?? 5);
      return hits.ok ? ok(spans(hits.value, scope)) : hits;
    },
  }),
  read_span: tool({
    description: "Reads one evidence span by its spanId.",
    input: z.strictObject({ spanId: z.string().min(1).max(100) }),
    run: async ({ spanId }, scope) => {
      const id = ChunkId.safeParse(spanId);
      if (!id.success) return ok(notFound("span with that spanId"));
      const chunk = await scope.sources.evidence.chunk(id.data);
      if (!chunk.ok) return chunk;
      return ok(
        chunk.value === null
          ? notFound("span with that spanId")
          : spans([{ chunk: chunk.value }], scope),
      );
    },
  }),
  list_files: tool({
    description: "Lists the engagement's evidence files.",
    input: z.strictObject({}),
    run: async (_input, scope) => {
      const files = scope.sources.files.map((file) => ({
        fileId: file.id,
        file: file.originalPath,
        mediaType: file.mediaType,
        parseStatus: file.parseStatus,
      }));
      return ok({ data: { files }, results: files.length });
    },
  }),
  get_control: tool({
    description: "Gets an ISM control's statement and guidance; the current control by default.",
    input: OptionalControl,
    run: async (input, scope) => {
      const control = controlOf(input, scope);
      if (control === undefined) return ok(notFound("control with that id in scope"));
      const { ismId, statement, guidance, topic } = control;
      return ok({ data: { control: { ismId, topic, statement, guidance } }, results: 1 });
    },
  }),
  get_rule_results: tool({
    description:
      "Gets the deterministic rules' findings about a control; the current one by default.",
    input: OptionalControl,
    run: async (input, scope) => {
      const found = findingsFor(scope.sources.findings, input.ismId ?? scope.control.ismId);
      const findings = found.map(({ ruleId, kind, subject, detail }) => ({
        ruleId,
        kind,
        subject,
        detail,
      }));
      return ok({ data: { findings }, results: findings.length });
    },
  }),
  get_memory: tool({
    description:
      "Gets the assessor's notes and decisions that bear on a control; the current one by default.",
    input: OptionalControl,
    run: async (input, scope) => {
      const control = controlOf(input, scope);
      if (control === undefined) return ok(notFound("control with that id in scope"));
      const items = await scope.sources.memory(control);
      if (!items.ok) return items;
      return ok({
        data: { memory: memoryData(items.value) },
        results: items.value.length,
        memory: items.value,
      });
    },
  }),
};

/** Memory items as the model sees them: quoted data. */
export const memoryData = (items: readonly MemoryItem[]) =>
  items.map(({ kind, text, ismIds, decision }) => ({ kind, text, ismIds, decision }));

/** The tools as the model is offered them. */
export const AGENT_TOOLS: readonly LlmTool[] = AgentToolName.options.map((name) => ({
  name,
  description: REGISTRY[name].description,
  input: REGISTRY[name].input,
}));

/** Where the tool box records each call (bound to the audit log by the loop). */
export type ToolAudit = (event: AuditEvent) => Promise<Result<unknown>>;

/** The tools for one control: runs calls within the budget and says what was used. */
export interface ToolBox {
  readonly tools: readonly LlmTool[];
  /** Calls left in the budget. */
  remaining(): number;
  /** The tools that ran, in order. */
  used(): readonly AgentToolName[];
  /** Runs one call and gives the tool message's text. Errors only when the sources fail. */
  call(call: LlmToolCall): Promise<Result<string>>;
}

const refusal = (error: string) => JSON.stringify({ error });
const OVER_BUDGET = refusal("The tool budget is used up; reply with your proposal now.");
const UNKNOWN = refusal(`Unknown tool; the tools are: ${AgentToolName.options.join(", ")}.`);
const BAD_INPUT = refusal("The arguments do not match the tool's input schema.");
const TOOL_FAILED = aaError("INTERNAL_UNEXPECTED", "A read-only tool of the agent failed");

/** The tool box of one control, recording what each call sends in `sent`. */
export function toolBox(scope: ToolScope, sent: Sent, audit: ToolAudit): ToolBox {
  const used: AgentToolName[] = [];
  let calls = 0;
  const record = (
    tool: AgentToolName | "unknown",
    outcome: "ok" | "refused" | "failed",
    results = 0,
  ) =>
    audit({
      action: "agent.tool_called",
      payload: { ismId: scope.control.ismId, tool, outcome, results },
    });
  const refused = async (tool: AgentToolName | "unknown", text: string) => {
    const audited = await record(tool, "refused");
    return audited.ok ? ok(text) : audited;
  };
  return {
    tools: AGENT_TOOLS,
    remaining: () => MAX_TOOL_CALLS - calls,
    used: () => used,
    async call({ name, arguments: args }) {
      const known = AgentToolName.safeParse(name);
      const tool = known.success ? known.data : "unknown";
      if (calls >= MAX_TOOL_CALLS) return refused(tool, OVER_BUDGET);
      calls += 1;
      if (!known.success) return refused(tool, UNKNOWN);
      const spec = REGISTRY[known.data];
      const input = parseJson(spec.input, args, () => TOOL_FAILED);
      if (!input.ok) return refused(known.data, BAD_INPUT);
      const output = await spec.run(input.value, scope);
      if (!output.ok) {
        const audited = await record(known.data, "failed");
        return audited.ok ? output : audited;
      }
      used.push(known.data);
      sent.add(output.value.chunks, output.value.memory);
      const audited = await record(known.data, "ok", output.value.results);
      return audited.ok ? ok(JSON.stringify(output.value.data)) : audited;
    },
  };
}

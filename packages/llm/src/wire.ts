import {
  type ChatReply,
  type ChatRequest,
  FinishReason,
  type LlmMessage,
  type LlmTool,
  type LlmToolCall,
  ModelServerText,
} from "@aa/core";
import type {
  ChatCompletionCreateParamsBase,
  ChatCompletionMessageParam,
  ChatCompletionTool,
} from "openai/resources/chat/completions";
import { z } from "zod";
import type { RequestShape } from "#src/provider-registry.ts";
import { jsonOnlyInstruction, withInstruction } from "#src/structured.ts";

/**
 * The OpenAI chat-completions wire format (chat completions only, never the Responses API): the
 * request built from an `LlmPort` request, and the reply checked with zod before any field is
 * read, since a model server is not trusted to send the shape its types promise.
 */

export const DEFAULT_MAX_TOKENS = 4096;
export const DEFAULT_TEMPERATURE = 0;
export const DEFAULT_SEED = 0;
const OUTPUT_NAME = "output";

/** The JSON Schema of what the model must write: the schema's input side, as zod parses it. */
export const jsonSchemaOf = (schema: z.ZodType): Record<string, unknown> =>
  z.toJSONSchema(schema, { io: "input", unrepresentable: "throw" });

function wireMessage(message: LlmMessage): ChatCompletionMessageParam {
  switch (message.role) {
    case "system":
    case "user":
      return { role: message.role, content: message.content };
    case "tool":
      return { role: "tool", tool_call_id: message.toolCallId, content: message.content };
    case "assistant": {
      const calls = message.toolCalls ?? [];
      const tool_calls = calls.map((call) => ({
        id: call.id,
        type: "function" as const,
        function: { name: call.name, arguments: call.arguments },
      }));
      return {
        role: "assistant",
        content: message.content,
        ...(calls.length > 0 && { tool_calls }),
      };
    }
  }
}

const wireTool = (tool: LlmTool): ChatCompletionTool => ({
  type: "function",
  function: {
    name: tool.name,
    description: tool.description,
    parameters: jsonSchemaOf(tool.input),
  },
});

/** The reply's length cap: the one asked for, never above the model's own (#266). */
export const replyCap = (asked: number | undefined, shape: RequestShape): number =>
  Math.min(asked ?? DEFAULT_MAX_TOKENS, shape.maxOutputTokens ?? Number.POSITIVE_INFINITY);

/**
 * The request body for `request` in the model's `shape`: the length cap (`replyCap`) under the
 * field the provider reads, `seed` and `temperature` only where they are taken, and `schema` as a `json_schema` response format
 * where it is honoured, otherwise as a JSON-only instruction in the leading system message (A1-T3).
 * Throws when a schema cannot be written as JSON Schema (a programmer error: a transform or a
 * custom type).
 */
export function chatParams(
  request: ChatRequest,
  model: string,
  schema: z.ZodType | undefined,
  shape: RequestShape,
): ChatCompletionCreateParamsBase {
  const tools = request.tools ?? [];
  const jsonSchema = schema === undefined ? undefined : jsonSchemaOf(schema);
  const instructed = jsonSchema !== undefined && !shape.jsonSchema;
  const messages = instructed
    ? withInstruction(request.messages, jsonOnlyInstruction(jsonSchema))
    : request.messages;
  return {
    model,
    messages: messages.map(wireMessage),
    [shape.maxTokensField]: replyCap(request.maxTokens, shape),
    ...(shape.temperature && { temperature: request.temperature ?? DEFAULT_TEMPERATURE }),
    ...(shape.seed && { seed: request.seed ?? DEFAULT_SEED }),
    ...(tools.length > 0 && { tools: tools.map(wireTool) }),
    ...(jsonSchema !== undefined &&
      shape.jsonSchema && {
        response_format: {
          type: "json_schema",
          json_schema: { name: OUTPUT_NAME, schema: jsonSchema, strict: true },
        },
      }),
  };
}

const WireUsage = z.object({
  prompt_tokens: z.int().nonnegative(),
  completion_tokens: z.int().nonnegative(),
});
/**
 * What a reply says about its server. Every field may be missing: Gemini's endpoint and many
 * OpenAI-compatible servers send no `system_fingerprint`, and some no `model` or `usage`.
 */
const WireMeta = {
  model: z.unknown().optional(),
  system_fingerprint: z.unknown().optional(),
  usage: WireUsage.nullish().catch(null),
};
const WireToolCall = z.object({
  id: z.string(),
  function: z.object({ name: z.string(), arguments: z.string() }),
});

export const WireReply = z.object({
  ...WireMeta,
  choices: z
    .array(
      z.object({
        finish_reason: z.unknown(),
        message: z.object({
          content: z.string().nullish(),
          tool_calls: z.array(WireToolCall).nullish(),
        }),
      }),
    )
    .min(1),
});
export type WireReply = z.infer<typeof WireReply>;

export const WireChunk = z.object({
  ...WireMeta,
  choices: z.array(
    z.object({
      finish_reason: z.unknown(),
      delta: z.object({ content: z.string().nullish() }).nullish(),
    }),
  ),
});
export type WireChunk = z.infer<typeof WireChunk>;

/** What a call learnt about the server, for its audit entry; anything odd is recorded as null. */
export interface ServerReport {
  readonly serverModel: string | null;
  readonly serverVersion: string | null;
  readonly promptTokens: number | null;
  readonly completionTokens: number | null;
}

const reported = (value: unknown): string | null => ModelServerText.safeParse(value).data ?? null;

export function serverReport(meta: Pick<WireReply, keyof typeof WireMeta>): ServerReport {
  return {
    serverModel: reported(meta.model),
    serverVersion: reported(meta.system_fingerprint),
    promptTokens: meta.usage?.prompt_tokens ?? null,
    completionTokens: meta.usage?.completion_tokens ?? null,
  };
}

export const finishReasonOf = (value: unknown): FinishReason =>
  FinishReason.safeParse(value).data ?? "other";

/** The port's reply from a checked wire reply (its first choice). */
export function chatReply(wire: WireReply): ChatReply {
  const [choice] = wire.choices;
  const toolCalls: LlmToolCall[] = (choice?.message.tool_calls ?? []).map((call) => ({
    id: call.id,
    name: call.function.name,
    arguments: call.function.arguments,
  }));
  const report = serverReport(wire);
  return {
    content: choice?.message.content ?? null,
    toolCalls,
    finishReason: finishReasonOf(choice?.finish_reason),
    promptTokens: report.promptTokens,
    completionTokens: report.completionTokens,
  };
}

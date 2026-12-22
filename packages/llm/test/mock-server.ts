import { type AuditEvent, checkAuditEvent, type ModelEndpoint, ok, type Result } from "@aa/core";

export { type HostedRoute, routeHostedTo } from "./hosted-route.ts";
export { answerReply, MADE_UP_QUOTE, syntheticModel } from "./synthetic-model.ts";

/**
 * `@aa/llm/testing`: a scripted OpenAI-compatible chat server on 127.0.0.1 for contract tests
 * (test code only; no real network). Each request takes the next scripted handler; with none
 * left it answers 500. Every reply is synthetic.
 */

export type Handler = (request: Request) => Response | Promise<Response>;

export interface RecordedRequest {
  readonly method: string;
  readonly path: string;
  readonly headers: Readonly<Record<string, string>>;
  readonly body: unknown;
}

export interface MockModelServer {
  /** The base URL to configure, `http://127.0.0.1:<port>/v1`. */
  readonly baseUrl: string;
  readonly port: number;
  readonly requests: RecordedRequest[];
  /** The most requests the server was handling at one time. */
  readonly peakConcurrency: () => number;
  script(...handlers: Handler[]): void;
  stop(): void;
}

export function mockModelServer(): MockModelServer {
  const handlers: Handler[] = [];
  const requests: RecordedRequest[] = [];
  let active = 0;
  let peak = 0;
  const server = Bun.serve({
    hostname: "127.0.0.1",
    port: 0,
    async fetch(request) {
      active += 1;
      peak = Math.max(peak, active);
      try {
        const text = await request.clone().text();
        requests.push({
          method: request.method,
          path: new URL(request.url).pathname,
          headers: Object.fromEntries(request.headers),
          body: text === "" ? null : JSON.parse(text),
        });
        const handler = handlers.shift();
        return handler === undefined
          ? new Response("unscripted", { status: 500 })
          : await handler(request);
      } finally {
        active -= 1;
      }
    },
  });
  const port = server.port ?? 0;
  return {
    baseUrl: `http://127.0.0.1:${port}/v1`,
    port,
    requests,
    peakConcurrency: () => peak,
    script: (...more) => handlers.push(...more),
    stop: () => server.stop(true),
  };
}

export interface ReplyOptions {
  readonly toolCalls?: readonly { id: string; name: string; arguments: string }[];
  readonly finishReason?: string;
  readonly model?: string;
  readonly fingerprint?: string;
  readonly usage?: { prompt_tokens: number; completion_tokens: number };
}

const META = { model: "synthetic-model-q4", fingerprint: "b4242-synthetic" };
const USAGE = { prompt_tokens: 12, completion_tokens: 5 };

/** A chat completion with `content`. */
export const completion =
  (content: string | null, options: ReplyOptions = {}): Handler =>
  () =>
    Response.json({
      id: "chatcmpl-synthetic",
      object: "chat.completion",
      model: options.model ?? META.model,
      system_fingerprint: options.fingerprint ?? META.fingerprint,
      choices: [
        {
          index: 0,
          finish_reason: options.finishReason ?? (options.toolCalls ? "tool_calls" : "stop"),
          message: {
            role: "assistant",
            content,
            ...(options.toolCalls && {
              tool_calls: options.toolCalls.map((call) => ({
                id: call.id,
                type: "function",
                function: { name: call.name, arguments: call.arguments },
              })),
            }),
          },
        },
      ],
      usage: options.usage ?? USAGE,
    });

/**
 * An embeddings reply: one vector per request text. `vectors` maps each input text to its vector;
 * by default a synthetic 8-dimension vector from the text's length. `shuffle` sends the items in
 * reverse order (the client must order them by `index`).
 */
export const embeddings =
  (
    vectors: (text: string, index: number) => readonly number[] = (text) =>
      Array.from({ length: 8 }, (_, d) => ((text.length + d) % 7) - 3),
    options: { readonly shuffle?: boolean; readonly model?: string } = {},
  ): Handler =>
  async (request) => {
    const { input } = (await request.json()) as { input: string[] };
    const data = input.map((text, index) => ({
      object: "embedding",
      index,
      embedding: vectors(text, index),
    }));
    return Response.json({
      object: "list",
      model: options.model ?? META.model,
      data: options.shuffle === true ? data.reverse() : data,
      usage: { prompt_tokens: input.length * 3, total_tokens: input.length * 3 },
    });
  };

const sseLine = (data: unknown) => `data: ${JSON.stringify(data)}\n\n`;
const chunk = (delta: object, finish: string | null) => ({
  id: "chatcmpl-synthetic",
  object: "chat.completion.chunk",
  model: META.model,
  system_fingerprint: META.fingerprint,
  choices: [{ index: 0, delta, finish_reason: finish }],
});

/**
 * A streamed completion of `deltas`, ending with a usage chunk and `[DONE]`. With `garbleAfter`,
 * the stream sends that many deltas and then a chunk that is not JSON.
 */
export const streamed =
  (deltas: readonly string[], options: { readonly garbleAfter?: number } = {}): Handler =>
  () => {
    const cut = options.garbleAfter;
    const lines = deltas.map((text) => sseLine(chunk({ content: text }, null)));
    const ending = [
      sseLine(chunk({}, "stop")),
      sseLine({ ...chunk({}, null), choices: [], usage: USAGE }),
      "data: [DONE]\n\n",
    ];
    const body =
      cut === undefined ? [...lines, ...ending] : [...lines.slice(0, cut), "data: {garbled\n\n"];
    return new Response(body.join(""), { headers: { "content-type": "text/event-stream" } });
  };

/** Streams `deltas`, then sends nothing more until the request is aborted. */
export const stalled =
  (deltas: readonly string[]): Handler =>
  (request) => {
    const body = new ReadableStream<string>({
      start(controller) {
        for (const text of deltas) controller.enqueue(sseLine(chunk({ content: text }, null)));
        request.signal.addEventListener("abort", () => controller.close());
      },
    });
    return new Response(body, { headers: { "content-type": "text/event-stream" } });
  };

export const status =
  (code: number, headers: Record<string, string> = {}): Handler =>
  () =>
    Response.json({ error: { message: "synthetic" } }, { status: code, headers });

/** Never answers until the request is aborted. */
export const hang = (): Handler => (request) =>
  new Promise((_, reject) =>
    request.signal.addEventListener("abort", () => reject(new Error("aborted"))),
  );

/**
 * An audit sink that keeps every event. Like the real log's `append`, it checks each event with
 * `checkAuditEvent` first (redacting every recovery-code candidate, more than the log does) and
 * refuses, keeping nothing, one that does not match.
 */
export function recordingSink(): {
  events: AuditEvent[];
  sink: (event: AuditEvent) => Promise<Result<unknown>>;
} {
  const events: AuditEvent[] = [];
  const sink = async (event: AuditEvent) => {
    const checked = checkAuditEvent(event);
    if (!checked.ok) return checked;
    events.push(checked.value);
    return ok(undefined);
  };
  return { events, sink };
}

/** A synthetic local chat endpoint at `baseUrl`. */
export const localEndpoint = (baseUrl: string): ModelEndpoint => ({
  provider: "llama-cpp",
  baseUrl,
  model: "synthetic-model",
  apiKey: { from: "none" },
});

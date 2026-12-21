import { GuiEvent, type GuiEventKind, type GuiEventOf, type GuiRequest } from "@aa/core";
import { buildProgram, type ProgramDeps } from "#src/program.ts";

const WAIT_MS = 15_000;

/** A request without its id: the driver numbers them. */
export type Sent = GuiRequest extends infer R
  ? R extends GuiRequest
    ? Omit<R, "id">
    : never
  : never;

/**
 * The desktop app, played by a test: writes request lines to `aa __gui` running in this process
 * and reads its events, each parsed with `GuiEvent` so a malformed event fails the test.
 */
export interface GuiDriver {
  readonly events: GuiEvent[];
  /** Every line the sidecar wrote, as written. */
  readonly lines: string[];
  /** Sends a request and returns its id. */
  send(request: Sent): number;
  /** Sends raw text, as a broken app might. */
  raw(text: string): void;
  /** Waits for the first event of `kind` after `from` that `match` accepts. */
  next<K extends GuiEventKind>(
    kind: K,
    match?: (event: GuiEventOf<K>) => boolean,
    from?: number,
  ): Promise<GuiEventOf<K>>;
  /** Sends a request and waits for its `done`; returns the events it caused. */
  request(request: Sent): Promise<GuiEvent[]>;
  /** Closes stdin, as the app does when it is killed, and waits for the sidecar to end. */
  close(): Promise<void>;
  /** The sidecar's run: settles once it has ended. */
  readonly ended: Promise<unknown>;
}

export function startGui(deps: Partial<ProgramDeps>, dataRoot: string): GuiDriver {
  const events: GuiEvent[] = [];
  const lines: string[] = [];
  let pending = "";
  const output = (chunk: string) => {
    pending += chunk;
    let end = pending.indexOf("\n");
    while (end !== -1) {
      const line = pending.slice(0, end);
      pending = pending.slice(end + 1);
      lines.push(line);
      events.push(GuiEvent.parse(JSON.parse(line)));
      end = pending.indexOf("\n");
    }
  };
  let input: ReadableStreamDefaultController<Uint8Array> | undefined;
  const stream = new ReadableStream<Uint8Array>({
    start(controller) {
      input = controller;
    },
  });
  const encoder = new TextEncoder();
  const write = (text: string) => input?.enqueue(encoder.encode(text));
  const ended = buildProgram({
    ...deps,
    guiChannel: { input: () => stream, write: output },
  }).parseAsync(["__gui", "--data-dir", dataRoot], { from: "user" });
  let nextId = 1;

  async function next<K extends GuiEventKind>(
    kind: K,
    match: (event: GuiEventOf<K>) => boolean = () => true,
    from = 0,
  ): Promise<GuiEventOf<K>> {
    const deadline = Date.now() + WAIT_MS;
    for (;;) {
      const found = events
        .slice(from)
        .find(
          (event): event is GuiEventOf<K> => event.event === kind && match(event as GuiEventOf<K>),
        );
      if (found !== undefined) return found;
      if (Date.now() > deadline) {
        const seen = events.map((e) =>
          e.event === "prompt" ? `prompt "${e.prompt.title}"` : e.event,
        );
        throw new Error(`waited for ${kind}; saw ${seen.join(", ")}`);
      }
      await Bun.sleep(5);
    }
  }

  const send = (request: Sent) => {
    const id = nextId++;
    write(`${JSON.stringify({ ...request, id })}\n`);
    return id;
  };

  return {
    events,
    lines,
    send,
    raw: write,
    next,
    async request(request) {
      const from = events.length;
      const id = send(request);
      await next("done", (event) => event.requestId === id, from);
      return events
        .slice(from)
        .filter((event) => event.requestId === id || event.requestId === undefined);
    },
    async close() {
      input?.close();
      await ended;
    },
    ended,
  };
}

/** The result of `actionId` among `events`, as `--json` prints it. */
export const resultOf = (events: readonly GuiEvent[], actionId: string): unknown =>
  events.find(
    (event): event is GuiEventOf<"result"> =>
      event.event === "result" && event.actionId === actionId,
  )?.data;

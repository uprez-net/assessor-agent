import {
  GUI_CONTROL_REQUESTS,
  type GuiEvent,
  type GuiEventOf,
  GuiEvent as GuiEventSchema,
  type GuiRequest,
} from "@aa/core";
import type { Transport } from "#src/engine/transport.ts";

/** A request before the client numbers it. */
export type Request = GuiRequest extends infer R
  ? R extends GuiRequest
    ? Omit<R, "id">
    : never
  : never;

/** What one request caused: every event that named it, in order. */
export interface Reply {
  readonly events: readonly GuiEvent[];
  /** The refusals and failures among them. */
  readonly errors: readonly GuiEventOf<"error">[];
}

/** The first event of `kind` in a reply. */
export const eventOf = <K extends GuiEvent["event"]>(
  reply: Reply,
  kind: K,
): GuiEventOf<K> | undefined =>
  reply.events.find((event): event is GuiEventOf<K> => event.event === kind);

/** The data of the `result` event for `actionId` in a reply: what `aa … --json` prints. */
export const resultData = (reply: Reply, actionId: string): unknown =>
  reply.events.find(
    (event): event is GuiEventOf<"result"> =>
      event.event === "result" && event.actionId === actionId,
  )?.data;

interface Pending {
  readonly events: GuiEvent[];
  readonly resolve: (reply: Reply) => void;
}

/**
 * The sidecar's protocol, as the webview speaks it (P14-T2). Each line in is parsed with
 * `GuiEvent` (anything else is dropped); each request gets an id and resolves on its `done` with
 * the events that named it. Work requests go one at a time, as the sidecar takes them; control
 * requests (answers, Stop, review decisions, activity) go at once.
 */
export class EngineClient {
  readonly #transport: Transport;
  readonly #listeners = new Set<(event: GuiEvent) => void>();
  readonly #pending = new Map<number, Pending>();
  #nextId = 1;
  #queue: Promise<unknown> = Promise.resolve();

  constructor(transport: Transport) {
    this.#transport = transport;
    transport.onLine((line) => this.receive(line));
  }

  /** One line from the sidecar. */
  receive(line: string): void {
    let value: unknown;
    try {
      value = JSON.parse(line);
    } catch {
      return;
    }
    const parsed = GuiEventSchema.safeParse(value);
    if (!parsed.success) return;
    const event = parsed.data;
    const id = event.requestId;
    const pending = id === undefined ? undefined : this.#pending.get(id);
    if (pending !== undefined) {
      if (event.event === "done") {
        this.#pending.delete(id as number);
        pending.resolve({
          events: pending.events,
          errors: pending.events.filter((e): e is GuiEventOf<"error"> => e.event === "error"),
        });
      } else pending.events.push(event);
    }
    for (const listener of this.#listeners) listener(event);
  }

  subscribe(listener: (event: GuiEvent) => void): () => void {
    this.#listeners.add(listener);
    return () => this.#listeners.delete(listener);
  }

  /** Sends `request`; resolves with what it caused once the sidecar says it is done. */
  request(request: Request): Promise<Reply> {
    const send = () => this.#send(request);
    if (GUI_CONTROL_REQUESTS.has(request.request)) return send();
    const next = this.#queue.then(send, send);
    this.#queue = next;
    return next;
  }

  #send(request: Request): Promise<Reply> {
    const id = this.#nextId++;
    return new Promise<Reply>((resolve) => {
      this.#pending.set(id, { events: [], resolve });
      this.#transport.send(JSON.stringify({ ...request, id })).catch(() => {
        this.#pending.delete(id);
        resolve({ events: [], errors: [ENGINE_DOWN] });
      });
    });
  }

  /** The engine stopped: every request waiting on it ends with that error. */
  abandon(): void {
    for (const [id, pending] of this.#pending) {
      this.#pending.delete(id);
      pending.resolve({ events: pending.events, errors: [ENGINE_DOWN] });
    }
  }
}

/** The error a request ends with when the engine is not there to answer. */
export const ENGINE_DOWN: GuiEventOf<"error"> = {
  event: "error",
  code: "INTERNAL_UNEXPECTED",
  exitCode: 3,
  message: "The engine is not running",
};

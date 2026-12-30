import {
  GUI_REQUEST_JOBS,
  type GuiEvent,
  type GuiEventOf,
  GuiEvent as GuiEventSchema,
  type GuiJob,
  type GuiRequest,
  jobsConflict,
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
  /** The request's id, which its output in the log names; undefined when it was never sent. */
  readonly id?: number;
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

interface Waiting {
  readonly request: Request;
  readonly job: GuiJob;
  readonly resolve: (reply: Reply) => void;
}

/**
 * Work whose end cannot be waited for: a long job, or the review, which ends when the assessor
 * leaves it. What conflicts with it is sent, and the engine says what is running.
 */
const openEnded = ({ lane, turn }: GuiJob): boolean => lane === "background" || turn === "review";

interface Pending {
  /** What it runs as; null for a control request. */
  readonly job: GuiJob | null;
  readonly events: GuiEvent[];
  readonly resolve: (reply: Reply) => void;
}

/**
 * The sidecar's protocol, as the webview speaks it (P14-T2). Each line in is parsed with
 * `GuiEvent` (anything else is dropped); each request gets an id and resolves on its `done` with
 * the events that named it. Work goes side by side where the engine allows it (`jobsConflict`,
 * #302): a request waits here for a short job it conflicts with, so opening a screen while another
 * loads is never refused. Control requests (answers, Stop, review decisions, activity) go at once.
 */
export class EngineClient {
  readonly #transport: Transport;
  readonly #listeners = new Set<(event: GuiEvent) => void>();
  readonly #pending = new Map<number, Pending>();
  #waiting: Waiting[] = [];
  #nextId = 1;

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
          id: id as number,
          events: pending.events,
          errors: pending.events.filter((e): e is GuiEventOf<"error"> => e.event === "error"),
        });
        this.#sendWaiting();
      } else pending.events.push(event);
    }
    for (const listener of this.#listeners) listener(event);
  }

  subscribe(listener: (event: GuiEvent) => void): () => void {
    this.#listeners.add(listener);
    return () => this.#listeners.delete(listener);
  }

  /**
   * Sends `request`, which runs as `job`; resolves with what it caused once the sidecar says it
   * is done.
   */
  request(
    request: Request,
    job: GuiJob | null = GUI_REQUEST_JOBS[request.request],
  ): Promise<Reply> {
    if (job === null) return this.#send(request, null);
    return new Promise((resolve) => {
      this.#waiting.push({ request, job, resolve });
      this.#sendWaiting();
    });
  }

  /**
   * Sends every waiting request that conflicts with no short job in hand, oldest first; one that
   * conflicts with an older request still waiting stays behind it.
   */
  #sendWaiting(): void {
    const waiting = this.#waiting;
    this.#waiting = [];
    for (const one of waiting) {
      const held = [...this.#pending.values()].some(
        ({ job }) => job !== null && !openEnded(job) && jobsConflict(job, one.job),
      );
      const behind = this.#waiting.some((older) => jobsConflict(older.job, one.job));
      if (held || behind) this.#waiting.push(one);
      else void this.#send(one.request, one.job).then(one.resolve);
    }
  }

  #send(request: Request, job: GuiJob | null): Promise<Reply> {
    const id = this.#nextId++;
    return new Promise<Reply>((resolve) => {
      this.#pending.set(id, { job, events: [], resolve });
      this.#transport.send(JSON.stringify({ ...request, id })).catch(() => {
        this.#pending.delete(id);
        resolve({ events: [], errors: [ENGINE_DOWN] });
        this.#sendWaiting();
      });
    });
  }

  /** The engine stopped: every request waiting on it ends with that error. */
  abandon(): void {
    for (const [id, pending] of this.#pending) {
      this.#pending.delete(id);
      pending.resolve({ events: pending.events, errors: [ENGINE_DOWN] });
    }
    for (const { resolve } of this.#waiting.splice(0))
      resolve({ events: [], errors: [ENGINE_DOWN] });
  }
}

/** The error a request ends with when the engine is not there to answer. */
export const ENGINE_DOWN: GuiEventOf<"error"> = {
  event: "error",
  code: "INTERNAL_UNEXPECTED",
  exitCode: 3,
  message: "The engine is not running",
};

import { expect } from "bun:test";
import { fixtureAssets } from "@aa/controls/testing";
import {
  type EngagementId,
  type FieldValues,
  GuiEvent,
  type GuiEventKind,
  type GuiEventOf,
  type GuiRequest,
  InitReport,
  type KeyStorePort,
  memoryKeyStore,
  type TimerPort,
} from "@aa/core";
import type { Handler, MockModelServer } from "@aa/llm/testing";
import { buildProgram, type ProgramDeps } from "#src/program.ts";
import { nonInteractivePrompter } from "#src/prompt/prompter.ts";
import { NAME, PASSPHRASE, type World } from "./engagement-support.ts";
import { SOURCE } from "./parse-fixtures.ts";
import { runProgram } from "./run-aa.ts";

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

interface Held {
  /** What the model answers before the call it holds. */
  readonly before?: readonly Handler[];
  readonly fields?: FieldValues;
  /** What it answers the held call with once released; nothing usable by default. */
  readonly reply?: Handler;
}

/** Starts an action and waits until the model holds the call after `before`; `release` lets it go. */
export async function heldRun(
  driver: GuiDriver,
  server: MockModelServer,
  actionId: string,
  { before = [], fields = {}, reply = () => new Response() }: Held = {},
) {
  const held = Promise.withResolvers<void>();
  const released = Promise.withResolvers<void>();
  server.script(...before, async (request) => {
    held.resolve();
    await released.promise;
    return reply(request);
  });
  const from = driver.events.length;
  const id = driver.send({ request: "runAction", actionId, fields });
  const ended = driver.next("done", (event) => event.requestId === id, from);
  await Promise.race([
    held.promise,
    ended.then(() => Promise.reject(new Error("it ended before the model was asked"))),
  ]);
  return { id, from, ended, release: () => released.resolve() };
}

/** The refusals and errors among `events`. */
export const errorsOf = (events: readonly GuiEvent[]) =>
  events.filter((event): event is GuiEventOf<"error"> => event.event === "error");

/** Opens the review screen, answering its question; returns the review's request id. */
export async function openReview(driver: GuiDriver) {
  const from = driver.events.length;
  const id = driver.send({ request: "runAction", actionId: "review", fields: {} });
  const { prompt } = await driver.next("prompt", (event) => event.requestId === id, from);
  const answer = { ok: true, value: "Synthetic Assessor" } as const;
  await driver.request({ request: "answerPrompt", promptId: prompt.promptId, answer });
  await driver.next("review", () => true, from);
  return id;
}

/** The result of `actionId` among `events`, as `--json` prints it. */
export const resultOf = (events: readonly GuiEvent[], actionId: string): unknown =>
  events.find(
    (event): event is GuiEventOf<"result"> =>
      event.event === "result" && event.actionId === actionId,
  )?.data;

/** A timer the test fires by hand. */
export function manualTimer() {
  const armed = new Set<() => void>();
  let count = 0;
  const timer: TimerPort = {
    after: (_ms, run) => {
      armed.add(run);
      count += 1;
      return () => void armed.delete(run);
    },
  };
  const fire = () => {
    for (const run of [...armed]) {
      armed.delete(run);
      run();
    }
  };
  /** `count` is how many waits were started so far. */
  return { timer, fire, count: () => count };
}

/** A world for the sidecar: no passphrase file, so every secret comes through the channel. */
export function guiWorld(
  dataRoot: string,
  options: { keychain?: boolean; timer?: TimerPort } = {},
  keyStore: KeyStorePort = memoryKeyStore({ available: options.keychain ?? true }),
) {
  const deps: Partial<ProgramDeps> = {
    assets: fixtureAssets("2000.01", "2000.06"),
    keyStore,
    env: {},
    prompter: nonInteractivePrompter,
    parseCommand: SOURCE,
    ...(options.timer !== undefined && { timer: options.timer }),
  };
  const world: World = {
    dataRoot,
    keyStore,
    env: {},
    run: (args, overrides = {}) =>
      runProgram({ ...deps, ...overrides }, [...args, "--data-dir", dataRoot]),
    init: async () => {
      throw new Error("not used");
    },
  };
  return { deps, world };
}

export const initOptions = (endpoint: string, extra: Record<string, unknown> = {}) => ({
  name: NAME,
  class: "P",
  ism: "2000.06",
  endpoint,
  recovery: true,
  ...extra,
});

/** Creates the synthetic engagement through the channel and unlocks it with the keychain. */
export async function createAndUnlock(driver: GuiDriver, endpoint: string): Promise<EngagementId> {
  const created = await driver.request({
    request: "createEngagement",
    options: initOptions(endpoint),
    passphrase: PASSPHRASE,
  } as never);
  const report = InitReport.parse(resultOf(created, "init"));
  expect(report.recoveryCode).not.toBeNull();
  const unlocked = await driver.request({
    request: "unlock",
    engagementId: report.engagementId,
    method: "keychain",
  });
  expect(unlocked.map((event) => event.event)).toContain("unlocked");
  return report.engagementId;
}

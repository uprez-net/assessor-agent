import { describe, expect, test } from "bun:test";
import { createLimiter, type Limiter } from "@aa/core";
import { setup, USER } from "./client-fixture.ts";
import { completion, localEndpoint, status } from "./mock-server.ts";

/** Clients that share one queue of requests, as those of one engagement do (SR-9, #302). */
const slow = () => Bun.sleep(60).then(() => completion("ok")(new Request("http://x")));

/** Waits until `ready`, for five seconds at most. */
async function until(ready: () => boolean): Promise<void> {
  for (let tries = 0; !ready() && tries < 500; tries += 1) await Bun.sleep(10);
  expect(ready()).toBe(true);
}

describe("clients sharing a queue", () => {
  test("the wait before a retry holds up no other client's call", async () => {
    const limiter = createLimiter();
    const waiting = Promise.withResolvers<void>();
    const retried = Promise.withResolvers<void>();
    const sleep = () => {
      waiting.resolve();
      return retried.promise;
    };
    const limited = setup({ limiter, retry: { tries: 2, baseDelayMs: 1, sleep, random: () => 0 } });
    limited.server.script(status(429), completion("ok"));
    const healthy = setup({ limiter });
    healthy.server.script(completion("ok"));
    const first = limited.client.chat({ messages: USER });
    await waiting.promise;
    expect((await healthy.client.chat({ messages: USER })).ok).toBe(true);
    retried.resolve();
    expect((await first).ok).toBe(true);
    expect(limited.audit.events[0]?.payload).toMatchObject({ attempts: 2, outcome: "ok" });
  });

  test("a call cancelled while it waits its turn ends at once, unsent and audited", async () => {
    const limiter = createLimiter();
    const gate = Promise.withResolvers<void>();
    const busy = setup({ limiter });
    busy.server.script((request) => gate.promise.then(() => completion("ok")(request)));
    const running = busy.client.chat({ messages: USER });
    const queued = Promise.withResolvers<void>();
    const seen: Limiter = {
      run: (task, options) => {
        queued.resolve();
        return limiter.run(task, options);
      },
    };
    const other = setup({ limiter: seen });
    const stop = new AbortController();
    const waiting = other.client.chat({ messages: USER, signal: stop.signal });
    await queued.promise;
    const waitedMs = 300;
    await Bun.sleep(waitedMs);
    stop.abort();
    expect(await waiting).toMatchObject({ ok: false, error: { code: "USER_CANCELLED" } });
    expect(other.server.requests).toHaveLength(0);
    const audited = other.audit.events[0]?.payload;
    expect(audited).toMatchObject({ attempts: 0, outcome: "cancelled" });
    // The wait for its turn is no part of how long the call took.
    expect((audited as { durationMs: number }).durationMs).toBeLessThan(waitedMs);
    gate.resolve();
    expect((await running).ok).toBe(true);
  });

  test("the client's own stop cancels its chat and embedding calls, and no other client's", async () => {
    const stop = new AbortController();
    const limiter = createLimiter();
    const stopped = setup({ limiter, parallel: 3, signal: stop.signal });
    const other = setup({ limiter, parallel: 3 });
    const gate = Promise.withResolvers<void>();
    const held = (request: Request) => gate.promise.then(() => completion("ok")(request));
    stopped.server.script(held, held);
    other.server.script(held);
    const own = new AbortController();
    const cancelled = [
      stopped.client.chat({ messages: USER, signal: own.signal }),
      stopped.client.embed({ texts: ["Synthetic text."] }),
    ];
    const running = other.client.chat({ messages: USER });
    await until(() => stopped.server.requests.length === 2 && other.server.requests.length === 1);
    stop.abort();
    for (const reply of await Promise.all(cancelled)) {
      expect(reply).toMatchObject({ ok: false, error: { code: "USER_CANCELLED" } });
    }
    gate.resolve();
    expect((await running).ok).toBe(true);
  });

  test("a server at its own slots holds up only its own calls", async () => {
    const limiter = createLimiter();
    const { server: small } = setup();
    const facts = { serverSlots: 1 };
    const one = setup({
      limiter,
      parallel: 4,
      endpoint: { ...localEndpoint(small.baseUrl), facts },
    });
    const many = setup({ limiter, parallel: 4 });
    small.script(slow, slow);
    many.server.script(slow, slow, slow);
    const calls = [one, one, many, many, many].map(({ client }) => client.chat({ messages: USER }));
    expect((await Promise.all(calls)).every((reply) => reply.ok)).toBe(true);
    expect(small.peakConcurrency()).toBe(1);
    expect(many.server.peakConcurrency()).toBe(3);
  });
});

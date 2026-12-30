import { afterEach, beforeEach, expect, test } from "bun:test";
import type { ModelRole } from "@aa/core";
import {
  completion,
  embeddings,
  type Handler,
  type MockModelServer,
  mockModelServer,
} from "@aa/llm/testing";
import { unwrap } from "@aa/store/testing";
import { modelClient } from "#src/model/client.ts";
import { runModelTest } from "#src/model/test-call.ts";
import { newWorld, type World, withOpened } from "./engagement-support.ts";

/**
 * One queue of model requests per open engagement (SR-9, #302): the clients that jobs side by side
 * make, chat and embeddings alike, keep to one request at a time unless `--parallel` allows more.
 */
let server: MockModelServer;
beforeEach(() => {
  server = mockModelServer();
});
afterEach(() => server.stop());

const USER = [{ role: "user" as const, content: "Synthetic question?" }];

async function configured(): Promise<{ world: World; id: string }> {
  const world = await newWorld();
  const { engagementId: id } = await world.init();
  for (const role of ["chat", "embeddings"]) {
    const model = ["--provider", "llama-cpp", "--base-url", server.baseUrl, "--model", "synthetic"];
    const set = await world.run(["model", "set", "--engagement", id, "--role", role, ...model]);
    expect(set.code).toBe(0);
  }
  return { world, id };
}

test.each([
  [undefined, 1],
  [3, 3],
])(
  "with --parallel %p, three clients send at most %p requests at once",
  async (parallel, most) => {
    const { world, id } = await configured();
    const slow: Handler = async (request) => {
      await Bun.sleep(60);
      const embeds = new URL(request.url).pathname.endsWith("/embeddings");
      return (embeds ? embeddings() : completion("ok"))(request);
    };
    server.script(slow, slow, slow);
    await withOpened(world, id, async (opened) => {
      const client = async (role: ModelRole) =>
        unwrap(await modelClient(opened, role, { ...world, parallel })).port;
      const [map, ask, search] = [
        await client("chat"),
        await client("chat"),
        await client("embeddings"),
      ];
      const replies = await Promise.all([
        map.chat({ messages: USER }),
        ask.chat({ messages: USER }),
        search.embed({ texts: ["Synthetic text."] }),
      ]);
      expect(replies.map((reply) => reply.ok)).toEqual([true, true, true]);
    });
    expect(server.peakConcurrency()).toBe(most);
  },
  60_000,
);

test("aa model test reports the model's own time, not its wait behind another job", async () => {
  const { world, id } = await configured();
  server.script(async (request) => {
    await Bun.sleep(1_500);
    return completion("ok")(request);
  }, completion("OK"));
  await withOpened(world, id, async (opened) => {
    const { port } = unwrap(await modelClient(opened, "chat", world));
    const busy = port.chat({ messages: USER });
    const report = unwrap(await runModelTest(opened, "chat", world));
    expect((await busy).ok).toBe(true);
    expect(report.latencyMs).toBeLessThan(1_000);
  });
}, 60_000);

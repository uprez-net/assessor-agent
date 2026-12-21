import { afterEach, beforeEach, describe, expect, setDefaultTimeout, test } from "bun:test";
import { type MockModelServer, mockModelServer, syntheticModel } from "@aa/llm/testing";
import type { BusyStep } from "@aa/ui";
import { auditTrail, newWorld } from "./engagement-support.ts";
import { rulesWorld } from "./rules-support.ts";
import { drivenTerminal, opened } from "./tui-support.ts";

setDefaultTimeout(60_000);

/**
 * Chat in `aa tui` (P12-T3): a question typed in the input box runs `aa ask`'s own code against
 * the mock model server, so the answer shown has only verified quotes, each with its file.
 */
let server: MockModelServer;
beforeEach(() => {
  server = mockModelServer();
});
afterEach(() => server.stop());

describe("chat in the app", () => {
  test("answers with verified quotes and their files, and shows each stage while it works", async () => {
    const setup = await rulesWorld("--endpoint", server.baseUrl);
    server.script(syntheticModel());
    const stages = new Set<string>();
    const terminal = drivenTerminal(async (a) => {
      await opened(a);
      const stop = a.store.subscribe(() => {
        for (const step of a.store.get().busy?.steps ?? ([] as BusyStep[])) stages.add(step.label);
      });
      a.controller.submit("When is the policy review due?");
      await a.idle();
      stop();
      const answer = a.store.get().entries.find((entry) => entry.kind === "answer");
      expect(answer?.kind === "answer" && answer.text).toBe(
        "The synthetic evidence answers the question.",
      );
      expect(answer?.kind === "answer" && answer.citations.map((c) => c.file)).toContain(
        "evidence/policies/access.md",
      );
      expect(answer?.kind === "answer" && answer.by).toContain("ask@1");
      a.controller.quit();
    });
    await setup.world.run(["tui", "--engagement", setup.id], { appTerminal: terminal });
    expect(terminal.failure()).toBeUndefined();
    expect([...stages]).toEqual(
      expect.arrayContaining([
        "Searching the evidence",
        "Asking default",
        "Checking every quote against its source",
      ]),
    );
    const trail = (await auditTrail(setup.world, setup.id)).map((entry) => entry.action);
    expect(trail.filter((action) => action === "model.called")).toHaveLength(1);
  });

  test("with no evidence ingested it points to /ingest and never calls the model", async () => {
    const world = await newWorld();
    const { engagementId } = await world.init("--endpoint", server.baseUrl);
    const terminal = drivenTerminal(async (a) => {
      await opened(a);
      a.controller.submit("hello");
      await a.idle();
      expect(a.transcript()).toContain("This engagement holds no evidence yet");
      expect(a.transcript()).toContain("Type /ingest");
      a.controller.quit();
    });
    await world.run(["tui", "--engagement", engagementId], { appTerminal: terminal });
    expect(terminal.failure()).toBeUndefined();
    expect(server.requests).toHaveLength(0);
  });
});

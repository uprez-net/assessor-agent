import { describe, expect, test } from "bun:test";
import { ENGINE_DOWN, EngineClient, eventOf, resultData } from "#src/engine/client.ts";
import { fakeTransport, settle } from "./support.ts";

describe("the engine client", () => {
  test("numbers requests and resolves each on its done, with the events that named it", async () => {
    const transport = fakeTransport();
    transport.reply = (request) =>
      request.request === "runAction"
        ? [
            {
              event: "result",
              actionId: "model-defaults",
              title: "Model defaults",
              data: { tiers: [] },
            },
          ]
        : [];
    const client = new EngineClient(transport);
    const reply = await client.request({
      request: "runAction",
      actionId: "model-defaults",
      fields: {},
    });
    expect(transport.sent[0]).toEqual({
      request: "runAction",
      actionId: "model-defaults",
      fields: {},
      id: 1,
    });
    expect(resultData(reply, "model-defaults")).toEqual({ tiers: [] });
    expect(eventOf(reply, "result")?.title).toBe("Model defaults");
    expect(reply.errors).toEqual([]);
  });

  test("work requests go one at a time; control requests go at once", async () => {
    const transport = fakeTransport();
    const client = new EngineClient(transport);
    void client.request({ request: "listEngagements" });
    void client.request({ request: "listActions" });
    void client.request({ request: "cancel" });
    await settle();
    expect(transport.sent.map((r) => r.request).sort()).toEqual(["cancel", "listEngagements"]);
    const first = transport.sent.find((r) => r.request === "listEngagements");
    transport.line({ event: "done", requestId: first?.id });
    await settle();
    expect(transport.sent.map((r) => r.request).at(-1)).toBe("listActions");
  });

  test("drops lines that are not events, and tells listeners of every event", async () => {
    const transport = fakeTransport();
    const client = new EngineClient(transport);
    const seen: string[] = [];
    client.subscribe((event) => seen.push(event.event));
    transport.line({ event: "nonsense" });
    client.receive("not json");
    transport.line({ event: "stage", label: "Hashing" });
    expect(seen).toEqual(["stage"]);
  });

  test("when the engine goes, every waiting request ends with that error", async () => {
    const client = new EngineClient(fakeTransport());
    const waiting = client.request({ request: "listEngagements" });
    await settle();
    client.abandon();
    expect((await waiting).errors).toEqual([ENGINE_DOWN]);
  });
});

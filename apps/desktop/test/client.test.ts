import { describe, expect, test } from "bun:test";
import type { EngagementId } from "@aa/core";
import { ENGINE_DOWN, EngineClient, eventOf, resultData } from "#src/engine/client.ts";
import { fakeTransport } from "./support.ts";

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

  test("work goes side by side, waits for a short job it conflicts with, and control goes at once", async () => {
    const transport = fakeTransport();
    const client = new EngineClient(transport);
    const id = "01a296a5-65be-77f4-8108-b822e0599c1d" as EngagementId;
    const sent = () => transport.sent.map((r) => r.request);
    void client.request({ request: "listEngagements" });
    void client.request({ request: "evidence.list" });
    void client.request({ request: "unlock", engagementId: id, method: "keychain" });
    void client.request({ request: "cancel" });
    expect(sent()).toEqual(["listEngagements", "evidence.list", "cancel"]);
    transport.line({ event: "done", requestId: 1 });
    expect(sent()).toHaveLength(3);
    transport.line({ event: "done", requestId: 2 });
    expect(sent().at(-1)).toBe("unlock");
    // Nothing runs beside an unlock, and what waited is sent once it is done.
    void client.request({ request: "evidence.list" });
    expect(sent()).toHaveLength(4);
    transport.line({ event: "done", requestId: 4 });
    expect(sent().at(-1)).toBe("evidence.list");
  });

  test("a request that keeps coming does not overtake an older one that waits", () => {
    const transport = fakeTransport();
    const client = new EngineClient(transport);
    const id = "01a296a5-65be-77f4-8108-b822e0599c1d" as EngagementId;
    const sent = () => transport.sent.map((r) => r.request);
    void client.request({ request: "evidence.list" });
    void client.request({ request: "unlock", engagementId: id, method: "keychain" });
    void client.request({ request: "listEngagements" });
    expect(sent()).toEqual(["evidence.list"]);
    transport.line({ event: "done", requestId: 1 });
    expect(sent()).toEqual(["evidence.list", "unlock"]);
    transport.line({ event: "done", requestId: 2 });
    expect(sent()).toEqual(["evidence.list", "unlock", "listEngagements"]);
  });

  test("what conflicts with a long job or the review is sent, for the engine to refuse", () => {
    for (const lasting of [{ lane: "background" }, { lane: "beside", turn: "review" }] as const) {
      const transport = fakeTransport();
      const client = new EngineClient(transport);
      void client.request({ request: "runAction", actionId: "long", fields: {} }, lasting);
      const alone = { request: "runAction", actionId: "export", fields: {} } as const;
      void client.request(alone, { lane: "alone" });
      expect(transport.sent.map((r) => r.actionId)).toEqual(["long", "export"]);
    }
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
    const sent = client.request({ request: "listEngagements" });
    const waiting = client.request({ request: "runAction", actionId: "x", fields: {} });
    client.abandon();
    expect((await sent).errors).toEqual([ENGINE_DOWN]);
    expect((await waiting).errors).toEqual([ENGINE_DOWN]);
  });
});

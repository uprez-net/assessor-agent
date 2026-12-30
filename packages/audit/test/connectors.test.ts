import { expect, test } from "bun:test";
import {
  type CollectionFinished,
  CollectionId,
  type CollectionStarted,
  type ConnectorConnected,
} from "@aa/core";
import { auditedEngagement, unwrap } from "./support.ts";

const CONNECTED: ConnectorConnected = {
  connector: "github",
  account: "synthetic-user",
  key: { from: "keychain" },
  authorised: true,
};
const started = (source: string, documents = ["a.md", "b.md"]): CollectionStarted => ({
  collectionId: CollectionId.generate(),
  connector: "github",
  source,
  version: "0".repeat(40),
  documents,
  authorised: true,
});
const finished = (
  { collectionId }: CollectionStarted,
  complete: boolean,
  notStored: string[] = [],
): CollectionFinished => ({
  collectionId,
  complete,
  stored: 3,
  unchanged: 0,
  notStored,
  masked: 1,
});

test("the log knows what is connected and which collections did not finish, after a reopen too", async () => {
  const engagement = await auditedEngagement(2);
  const { log } = engagement;
  expect(log.connectors.connected.size).toBe(0);
  unwrap(await log.append("assessor", { action: "connector.connected", payload: CONNECTED }));
  expect(log.connectors.connected.get("github")).toEqual(CONNECTED);

  const [cut, whole, accepted] = [started("a/cut"), started("a/whole"), started("a/accepted")];
  for (const payload of [cut, whole, accepted]) {
    unwrap(await log.append("assessor", { action: "connector.collection_started", payload }));
  }
  const ended = [finished(whole, true), finished(accepted, false)];
  for (const payload of ended) {
    unwrap(await log.append("assessor", { action: "connector.collection_finished", payload }));
  }
  const partial = [...log.connectors.partial.values()].map(({ source }) => source);
  expect(partial).toEqual(["a/cut", "a/accepted"]);
  const { collectionId } = accepted;
  unwrap(
    await log.append("assessor", {
      action: "connector.partial_accepted",
      payload: { collectionId },
    }),
  );
  const reopened = unwrap(await engagement.reopen());
  expect([...reopened.connectors.partial.values()]).toEqual([cut]);
  expect(reopened.connectors.connected.size).toBe(1);

  const collect = async (payload: CollectionStarted, notStored: string[] = []) => {
    unwrap(await reopened.append("assessor", { action: "connector.collection_started", payload }));
    const end = {
      action: "connector.collection_finished",
      payload: finished(payload, true, notStored),
    } as const;
    unwrap(await reopened.append("assessor", end));
  };
  // A later one that covers only some of its documents leaves the rest missing.
  await collect(started("a/cut", ["b.md", "c.md"]));
  expect([...reopened.connectors.partial.values()]).toEqual([{ ...cut, documents: ["a.md"] }]);
  await collect(started("b/other", ["a.md"]));
  expect(reopened.connectors.partial.size).toBe(1);
  // One that asked for it and could not store it leaves it missing too.
  await collect(started("a/cut", ["a.md"]), ["a.md"]);
  expect(reopened.connectors.partial.size).toBe(1);
  await collect(started("a/cut", ["a.md"]));
  unwrap(
    await reopened.append("assessor", {
      action: "connector.disconnected",
      payload: { connector: "github" },
    }),
  );
  expect(reopened.connectors).toEqual({ connected: new Map(), partial: new Map() });
});

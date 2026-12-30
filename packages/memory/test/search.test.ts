import { describe, expect, test } from "bun:test";
import { aaError, err, type MemoryItem, ModelName } from "@aa/core";
import { parseQuery } from "@aa/search";
import { wordEmbedder } from "@aa/search/testing";
import { MEMORY_VECTORS_TABLE } from "@aa/store";
import { errorCode, scanForCanaries, unwrap } from "@aa/store/testing";
import {
  addMemoryItem,
  deleteMemoryItem,
  editMemoryItem,
  type MemoryEmbedding,
  memoryForControl,
  rankByKeyword,
  searchMemory,
} from "#src/index.ts";
import { memoryWorld } from "./support.ts";

/** Synthetic notes only (guardrail 6). */
const NOTES = [
  "Patching evidence is in the change tickets, not the policy.",
  "Multi-factor authentication for admins is shown by the identity provider export.",
  "Backups are tested quarterly; ask for the restore log.",
];
const MODEL = ModelName.parse("synthetic-embed");
const query = (text: string) => unwrap(parseQuery(text));
/** The ids of `items` at these positions, in this order. */
const ids = (items: readonly MemoryItem[], ...at: number[]) =>
  at.map((i) => (items[i] as MemoryItem).id);

async function seeded() {
  const world = await memoryWorld();
  const items: MemoryItem[] = [];
  for (const [i, text] of NOTES.entries()) {
    const ismIds = i === 0 ? ["ISM-1690"] : [];
    items.push(unwrap(await addMemoryItem(world.context, { kind: "note", text, ismIds })));
  }
  const { embedder, requests } = wordEmbedder();
  const embedding: MemoryEmbedding = { embedder, model: MODEL };
  return { ...world, items, embedder, requests, embedding };
}

describe("the keyword leg over memory", () => {
  test("ranks matching items by bm25, phrases in order, all or any words", () => {
    const item = (id: string, text: string) => ({ id, text }) as unknown as MemoryItem;
    const items = [
      item("01", "patch tickets"),
      item("02", "patch patch patch policy tickets"),
      item("03", "unrelated words"),
    ];
    const ranked = rankByKeyword(items, query("patch"), "all");
    expect(ranked.map((hit): string => hit.item.id)).toEqual(["02", "01"]);
    expect(ranked[1]?.spans).toEqual([{ start: 0, end: 5 }]);
    expect(rankByKeyword(items, query('"tickets patch"'), "all")).toEqual([]);
    expect(rankByKeyword(items, query("policy unrelated"), "all")).toEqual([]);
    expect(rankByKeyword(items, query("policy unrelated"), "any")).toHaveLength(2);
  });
});

describe("memory search", () => {
  test("searches at once embed each item once (#302)", async () => {
    const { store, embedding, requests } = await seeded();
    const search = () =>
      searchMemory(store, embedding, { query: query("restore log"), text: "restore log" });
    const found = (await Promise.all([search(), search(), search()])).map(unwrap);
    // Whichever search has the first turn embeds them all.
    expect(found.map((result) => result.embedded).sort()).toEqual([0, 0, NOTES.length]);
    expect(found[1]?.hits).toEqual(found[0]?.hits ?? []);
    // Three queries, and one batch of notes.
    expect(requests).toHaveLength(4);
  });

  test("an item edited or deleted during a search stores no vector of its old text (#302)", async () => {
    const { store, context, items, embedder } = await seeded();
    const [edited, deleted, kept] = items as [MemoryItem, MemoryItem, MemoryItem];
    let calls = 0;
    const embedding: MemoryEmbedding = {
      model: MODEL,
      embedder: {
        async embed(request) {
          calls += 1;
          // The second call embeds the notes, already listed.
          if (calls === 2) {
            unwrap(await editMemoryItem(context, edited.id, { text: "Synthetic new words." }));
            unwrap(await deleteMemoryItem(context, deleted.id));
          }
          return embedder.embed(request);
        },
      },
    };
    const request = { query: query("restore log"), text: "restore log" };
    const found = unwrap(await searchMemory(store, embedding, request));
    expect(found).toMatchObject({ mode: "hybrid", embedded: 1 });
    const stored = unwrap(await store.list(MEMORY_VECTORS_TABLE));
    expect(stored.map((vector) => vector.id)).toEqual([kept.id]);
    expect(unwrap(await searchMemory(store, embedding, request)).embedded).toBe(1);
  });

  test("keyword only says why, and finds items by their words", async () => {
    const { store, items } = await seeded();
    const found = unwrap(
      await searchMemory(store, { reason: "requested" }, { query: query("tickets"), text: "" }),
    );
    expect(found).toMatchObject({ mode: "keyword", keywordOnly: "requested", embedded: 0 });
    expect(found.hits.map((hit) => hit.item.id)).toEqual(ids(items, 0));
    const filtered = unwrap(
      await searchMemory(
        store,
        { reason: "requested" },
        { query: query("tickets"), text: "", filter: { ismIds: ["ISM-1173"] } },
      ),
    );
    expect(filtered.hits).toEqual([]);
  });

  test("hybrid: embeds the query and new items once, seals their vectors, fuses both legs", async () => {
    const { store, items, embedding, requests, root } = await seeded();
    const request = { query: query("restore log"), text: "restore log", match: "any" as const };
    const first = unwrap(await searchMemory(store, embedding, request));
    expect(first).toMatchObject({ mode: "hybrid", embedded: NOTES.length });
    expect(first.keywordOnly).toBeUndefined();
    expect(first.hits[0]?.item.id).toBe(items[2]?.id);
    expect(first.hits[0]?.spans.length).toBeGreaterThan(0);
    // A model of no known family takes no query prefix (decision 0011).
    expect(requests[0]?.texts).toEqual(["restore log"]);
    expect(requests[1]?.texts).toEqual(NOTES);
    // The audit entry of the embedding call names the items it sent, never their text.
    expect(requests[1]?.context).toEqual({ memoryItemIds: items.map((item) => item.id) });
    expect(unwrap(await store.list(MEMORY_VECTORS_TABLE))).toHaveLength(NOTES.length);

    const again = unwrap(await searchMemory(store, embedding, request));
    expect(again.embedded).toBe(0);
    expect(requests).toHaveLength(3);
    unwrap(store.checkpoint());
    const scan = await scanForCanaries(root, ["restore log", "change tickets"]);
    expect(scan.hits).toEqual([]);
  });

  test("an edit or a new model makes an item's vector stale, and a delete drops it", async () => {
    const { store, items, embedding, context, requests } = await seeded();
    const request = { query: query("tickets"), text: "tickets", match: "any" as const };
    unwrap(await searchMemory(store, embedding, request));
    unwrap(
      await editMemoryItem(context, items[1]?.id as MemoryItem["id"], { text: "MFA tickets" }),
    );
    const edited = unwrap(await searchMemory(store, embedding, request));
    expect(edited.embedded).toBe(1);
    expect(requests.at(-1)?.texts).toEqual(["MFA tickets"]);
    const other = { ...embedding, model: ModelName.parse("synthetic-embed-2") };
    expect(unwrap(await searchMemory(store, other, request)).embedded).toBe(NOTES.length);
    unwrap(await deleteMemoryItem(context, items[0]?.id as MemoryItem["id"]));
    expect(unwrap(await store.list(MEMORY_VECTORS_TABLE))).toHaveLength(NOTES.length - 1);
  });

  test("falls back to keywords when the model is unavailable, and fails on anything else", async () => {
    const { store, items } = await seeded();
    const request = { query: query("tickets"), text: "tickets" };
    const down = { embed: async () => err(aaError("INTERNAL_MODEL_UNAVAILABLE", "synthetic")) };
    const fallback = unwrap(await searchMemory(store, { embedder: down, model: MODEL }, request));
    expect(fallback).toMatchObject({ mode: "keyword", keywordOnly: "model_unavailable" });
    expect(fallback.hits.map((hit) => hit.item.id)).toEqual(ids(items, 0));
    const refused = {
      embed: async () => err(aaError("SECURITY_HOSTED_PROVIDER_REFUSED", "synthetic")),
    };
    const failed = await searchMemory(store, { embedder: refused, model: MODEL }, request);
    expect(errorCode(failed)).toBe("SECURITY_HOSTED_PROVIDER_REFUSED");
    const bad = await searchMemory(store, { reason: "requested" }, { ...request, limit: 0 });
    expect(errorCode(bad)).toBe("USER_INVALID_ARGUMENT");
  });
});

describe("memory for a control", () => {
  test("gives the control's own items first, then the best others for its statement", async () => {
    const { store, items, context } = await seeded();
    const later = unwrap(
      await addMemoryItem(context, { kind: "style", text: "Say patched.", ismIds: ["ISM-1690"] }),
    );
    const control = {
      ismId: "ISM-1690",
      statement: "Patches for applications are applied within two weeks; backups are tested.",
    };
    const got = unwrap(await memoryForControl(store, { reason: "not_configured" }, control, 3));
    expect(got.map((item) => item.id)).toEqual(ids([...items, later], 0, 3, 2));
    const one = unwrap(await memoryForControl(store, { reason: "not_configured" }, control, 1));
    expect(one).toHaveLength(1);
  });

  test("keeps its search within the hit cap when the limit is large", async () => {
    const { store, items } = await seeded();
    const control = { ismId: "ISM-1690", statement: "Backups and patching evidence." };
    // One linked item and a limit of 100 would ask the search for 101 hits.
    const got = unwrap(await memoryForControl(store, { reason: "not_configured" }, control, 100));
    expect(got.map((item) => item.id)).toEqual(ids(items, 0, 2));
  });
});

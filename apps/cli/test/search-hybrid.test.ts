import { afterEach, beforeEach, describe, expect, test } from "bun:test";
import { AuditVerifyReport, IndexRebuildReport } from "@aa/core";
import { embeddings, type MockModelServer, mockModelServer } from "@aa/llm/testing";
import { scanForCanaries } from "@aa/store/testing";
import { wordVector } from "@aa/vector/testing";
import type { World } from "./engagement-support.ts";
import { jsonErrorCode } from "./engagement-support.ts";
import { CANARY, ingestedWorld, PACK, searchReport as report } from "./search-support.ts";

let server: MockModelServer;
beforeEach(() => {
  server = mockModelServer();
});
afterEach(() => server.stop());

/** The mock server answers `count` embedding requests with word vectors, as `serverModel`. */
const answer = (count: number, serverModel = "synthetic-embed-q8") =>
  server.script(
    ...Array.from({ length: count }, () =>
      embeddings((text) => Array.from(wordVector(text)), { model: serverModel }),
    ),
  );

async function setEmbeddings(
  world: World,
  id: string,
  baseUrl = server.baseUrl,
  extra: string[] = [],
) {
  const local = ["--provider", "llama-cpp", "--base-url", baseUrl, "--model", "synthetic-embed"];
  const set = await world.run([
    "model",
    "set",
    "--engagement",
    id,
    "--role",
    "embeddings",
    ...local,
    ...extra,
  ]);
  expect(set.code).toBe(0);
}

const inputs = (at: number) =>
  (server.requests[at]?.body as { input?: string[] } | undefined)?.input ?? [];

describe("aa search, hybrid (P3-T2)", () => {
  test("embeds the query and the new chunks, fuses both legs, and keeps vectors sealed", async () => {
    const { world, id, search } = await ingestedWorld();
    await setEmbeddings(world, id);
    answer(2);
    const first = report((await search("multi-factor", "authentication", "--json")).stdout);
    expect(first).toMatchObject({ mode: "hybrid", embedded: Object.keys(PACK).length });
    expect(first.keywordOnly).toBeUndefined();
    expect(first.hits[0]?.path).toBe("evidence/policies/mfa.txt");
    // The query went first, then the chunks; a model of no known family takes no prefix on
    // either (its embedding profile is generic, decision 0011).
    expect(server.requests.map((request) => request.path)).toEqual([
      "/v1/embeddings",
      "/v1/embeddings",
    ]);
    expect(inputs(0)).toHaveLength(1);
    expect(inputs(0)[0]).toBe("multi-factor authentication");
    expect(inputs(1).some((text) => text.includes("ISM-1690"))).toBe(true);

    // The next search embeds the query alone. The vector leg ranks every chunk, so the hits hold
    // chunks the keyword leg did not match, after the one both legs ranked first.
    answer(1);
    const second = report((await search("privileged", "accounts", "--json")).stdout);
    expect(second).toMatchObject({ mode: "hybrid", embedded: 0 });
    expect(server.requests).toHaveLength(3);
    expect(second.hits.map((hit) => hit.path)).toHaveLength(Object.keys(PACK).length);
    expect(second.hits[0]?.path).toBe("evidence/policies/mfa.txt");
    answer(1);
    const text = await search("ISM-1690");
    expect(text.stdout).toContain("hybrid search, keyword and vector");

    const verify = await world.run(["audit", "verify", "--engagement", id, "--json"]);
    expect(AuditVerifyReport.parse(JSON.parse(verify.stdout)).status).toBe("intact");
    const scan = await scanForCanaries(world.dataRoot, [CANARY, CANARY.toLowerCase()]);
    expect(scan.hits).toEqual([]);
  }, 60_000);

  test("--keyword-only asks no model, and says so", async () => {
    const { world, id, search } = await ingestedWorld();
    await setEmbeddings(world, id);
    const run = report((await search("ISM-1173", "--keyword-only", "--json")).stdout);
    expect(run).toMatchObject({ mode: "keyword", keywordOnly: "requested", embedded: 0 });
    expect(run.hits.map((hit) => hit.path)).toEqual(["evidence/policies/mfa.txt"]);
    expect(server.requests).toEqual([]);
  }, 60_000);

  test("an unreachable model leaves the keyword leg alone, and says why", async () => {
    const { world, id, search } = await ingestedWorld();
    server.stop();
    await setEmbeddings(world, id);
    const json = report((await search("ISM-1173", "--json")).stdout);
    expect(json).toMatchObject({ mode: "keyword", keywordOnly: "model_unavailable" });
    expect(json.hits.map((hit) => hit.path)).toEqual(["evidence/policies/mfa.txt"]);
    const text = await search("ISM-1173");
    expect(text.code).toBe(0);
    expect(text.stdout).toContain("keyword search only");
  }, 60_000);

  test("a missing API key leaves the keyword leg alone, and says why", async () => {
    const { world, id, search } = await ingestedWorld();
    await setEmbeddings(world, id, server.baseUrl, ["--key-env", "SYNTHETIC_UNSET_EMBED_KEY"]);
    const json = report((await search("ISM-1173", "--json")).stdout);
    expect(json).toMatchObject({ mode: "keyword", keywordOnly: "model_setup_failed" });
    expect(json.hits.map((hit) => hit.path)).toEqual(["evidence/policies/mfa.txt"]);
    expect(server.requests).toEqual([]);
    const text = await search("ISM-1173");
    expect(text.code).toBe(0);
    expect(text.stdout).toContain("the embedding model could not be set up");
  }, 60_000);

  test("another server model refuses the vector leg until aa index rebuild", async () => {
    const { world, id, search } = await ingestedWorld();
    const rebuild = () => world.run(["index", "rebuild", "--engagement", id, "--json"]);
    const unset = await rebuild();
    expect(unset.code).toBe(1);
    expect(jsonErrorCode(unset)).toBe("USER_INVALID_ARGUMENT");

    await setEmbeddings(world, id);
    answer(2);
    expect(report((await search("tls", "--json")).stdout).mode).toBe("hybrid");
    answer(1, "another-embed-model");
    const refused = report((await search("tls", "--json")).stdout);
    expect(refused).toMatchObject({ mode: "keyword", keywordOnly: "index_mismatch" });
    expect(refused.hits.map((hit) => hit.path)).toEqual(["evidence/registers/tls.csv"]);

    answer(2, "another-embed-model");
    const rebuilt = await rebuild();
    expect(rebuilt.code).toBe(0);
    const chunks = Object.keys(PACK).length;
    expect(IndexRebuildReport.parse(JSON.parse(rebuilt.stdout))).toEqual({
      engagementId: id,
      embedded: chunks,
    });
    answer(1, "another-embed-model");
    expect(report((await search("tls", "--json")).stdout)).toMatchObject({
      mode: "hybrid",
      embedded: 0,
    });
    const verify = await world.run(["audit", "verify", "--engagement", id, "--json"]);
    expect(AuditVerifyReport.parse(JSON.parse(verify.stdout)).status).toBe("intact");
  }, 60_000);
});

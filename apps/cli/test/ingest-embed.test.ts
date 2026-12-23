import { afterEach, beforeEach, describe, expect, test } from "bun:test";
import { IngestReport } from "@aa/core";
import { embeddings, type MockModelServer, mockModelServer } from "@aa/llm/testing";
import { wordVector } from "@aa/vector/testing";
import { jsonErrorCode, newWorld, type World } from "./engagement-support.ts";
import { evidencePack } from "./ingest-support.ts";
import { SOURCE } from "./parse-fixtures.ts";
import { runAa } from "./run-aa.ts";
import { PACK, searchReport } from "./search-support.ts";

/**
 * Embedding at ingest (#269): `aa ingest` embeds the new chunks with the configured embeddings
 * model, so the first search embeds only its query; `--no-embed` leaves them; a model that cannot
 * be reached fails nothing and is said in one line. Every call goes to a mock server on 127.0.0.1.
 */
let server: MockModelServer;
beforeEach(() => {
  server = mockModelServer();
});
afterEach(() => server.stop());

const answer = (count: number) =>
  server.script(
    ...Array.from({ length: count }, () =>
      embeddings((text) => Array.from(wordVector(text)), { model: "synthetic-embed-q8" }),
    ),
  );

async function world(baseUrl = server.baseUrl) {
  const w: World = await newWorld();
  const { engagementId: id } = await w.init();
  const model = ["--provider", "llama-cpp", "--base-url", baseUrl, "--model", "synthetic-embed"];
  const set = await w.run(["model", "set", "--engagement", id, "--role", "embeddings", ...model]);
  expect(set.code).toBe(0);
  const root = await evidencePack(PACK);
  const ingest = (...extra: string[]) =>
    w.run(["ingest", root, "--engagement", id, "--json", ...extra], { parseCommand: SOURCE });
  return { w, id, ingest };
}

describe("aa ingest embeds the new chunks", () => {
  test("by default, so the first search embeds only its query", async () => {
    const { w, id, ingest } = await world();
    // The probe, then one batch of the pack's chunks.
    answer(2);
    const run = await ingest("--parallel", "2");
    expect(run.code).toBe(0);
    const report = IngestReport.parse(JSON.parse(run.stdout));
    expect(report.embedded).toBe(report.chunks);
    expect(report.notEmbedded).toBeUndefined();
    expect(server.requests).toHaveLength(2);
    answer(1);
    const found = await w.run(["search", "patched", "--engagement", id, "--json"]);
    expect(searchReport(found.stdout)).toMatchObject({ mode: "hybrid", embedded: 0 });
    expect(server.requests).toHaveLength(3);
  }, 60_000);

  test("--no-embed leaves them for the first search, and says so", async () => {
    const { ingest } = await world();
    const run = await ingest("--no-embed");
    expect(run.code).toBe(0);
    expect(IngestReport.parse(JSON.parse(run.stdout)).notEmbedded).toBe("requested");
    expect(server.requests).toEqual([]);
  }, 60_000);

  test("a model that cannot be reached fails nothing: the evidence is stored and the line says why", async () => {
    const { w, id } = await world("http://127.0.0.1:9/v1");
    const root = await evidencePack(PACK);
    const run = await w.run(["ingest", root, "--engagement", id], { parseCommand: SOURCE });
    expect(run.code).toBe(0);
    expect(run.stdout).toContain(
      "Not all embedded: keyword search only, the embedding model could not be reached",
    );
  }, 60_000);

  test("a stop before the chunks are embedded says so, and the next search embeds them", async () => {
    const { w, id, ingest } = await world();
    // Ctrl-C while the model's probe is answered: no batch starts after it.
    server.script(
      embeddings(
        (text) => {
          process.emit("SIGINT");
          return Array.from(wordVector(text));
        },
        { model: "synthetic-embed-q8" },
      ),
    );
    const run = await ingest();
    const report = IngestReport.parse(JSON.parse(run.stdout));
    expect(report).toMatchObject({ embedded: 0, notEmbedded: "stopped" });
    expect(server.requests).toHaveLength(1);
    answer(3);
    const found = await w.run(["search", "patched", "--engagement", id, "--json"]);
    expect(searchReport(found.stdout)).toMatchObject({ mode: "hybrid" });
    expect(searchReport(found.stdout).embedded).toBeGreaterThan(0);
  }, 60_000);

  test("a security refusal of the embeddings model exits 2; the evidence stays stored", async () => {
    const { w, id } = await world();
    const root = await evidencePack(PACK);
    // A proxy variable would carry the local model call off the machine: the allow-list refuses.
    const env = { ...w.env, HTTP_PROXY: "http://127.0.0.1:9" };
    const args = ["ingest", root, "--engagement", id, "--json"];
    const run = await w.run(args, { parseCommand: SOURCE, env });
    expect(run.code).toBe(2);
    expect(jsonErrorCode(run)).toBe("SECURITY_ENDPOINT_NOT_ALLOWED");
    expect(server.requests).toEqual([]);
    const again = await w.run([...args, "--no-embed"], { parseCommand: SOURCE });
    expect(IngestReport.parse(JSON.parse(again.stdout)).unchanged).toBeGreaterThan(0);
  }, 60_000);

  test("--parse-workers N parses several files at once; a bad N is refused before anything runs", async () => {
    const { ingest } = await world();
    const run = await ingest("--no-embed", "--parse-workers", "3");
    expect(run.code).toBe(0);
    expect(IngestReport.parse(JSON.parse(run.stdout)).complete).toBe(true);
    for (const bad of ["0", "9", "many"]) {
      const refused = await runAa(["ingest", ".", "--engagement", "x", "--parse-workers", bad]);
      expect(refused.code).toBe(1);
      expect(refused.stderr).toContain("expected a whole number from 1 to 8");
    }
  }, 60_000);
});

import { expect, test } from "bun:test";
import { AskReport, evidenceLocation, SearchReport } from "@aa/core";
import { mockModelServer, syntheticModel } from "@aa/llm/testing";
import { buildZip, readFixture } from "@aa/parse/testing";
import { newWorld } from "./engagement-support.ts";
import { evidencePack } from "./ingest-support.ts";
import { SOURCE } from "./parse-fixtures.ts";

test("Ask JSON agrees with search for a nested EML attachment, a ZIP CSV, and workbook cells", async () => {
  const server = mockModelServer();
  try {
    const world = await newWorld();
    const { engagementId } = await world.init("--endpoint", server.baseUrl);
    const args = ["--engagement", engagementId, "--json"];
    const root = await evidencePack({
      "mail.zip": buildZip([{ name: "notice.eml", data: await readFixture("sample.eml") }]),
      "register.zip": buildZip([{ name: "tracker.csv", data: await readFixture("sample.csv") }]),
      "patch.xlsx": await readFixture("sample.xlsx"),
    });
    expect((await world.run(["ingest", root, ...args], { parseCommand: SOURCE })).code).toBe(0);
    for (const fixture of [
      {
        term: "Passwords rotate",
        source: { path: "evidence/mail.zip", entryPath: ["notice.eml", "note.txt"] },
      },
      {
        term: "Pending change window",
        source: {
          path: "evidence/register.zip",
          entryPath: ["tracker.csv"],
          lineEnd: 7,
          cellRange: "A1:D6",
        },
      },
      {
        term: "Reviewed by the system owner",
        source: { path: "evidence/patch.xlsx", page: 3, cellRange: "A1:B1" },
      },
    ]) {
      server.script(syntheticModel());
      const answer = AskReport.parse(
        JSON.parse((await world.run(["ask", fixture.term, ...args])).stdout),
      );
      const citation = answer.citations[0];
      expect(citation?.sourceLocation).toMatchObject(fixture.source);
      const search = SearchReport.parse(
        JSON.parse(
          (await world.run(["search", `"${fixture.term}"`, "--keyword-only", ...args])).stdout,
        ),
      );
      const hit = search.hits.find(({ chunkId }) => chunkId === citation?.span.chunkId);
      expect(hit).toBeDefined();
      if (hit !== undefined)
        expect(citation?.sourceLocation).toEqual(evidenceLocation(hit.path, hit));
    }
  } finally {
    server.stop();
  }
}, 60_000);

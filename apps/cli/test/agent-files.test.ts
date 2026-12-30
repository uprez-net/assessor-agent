import { expect, setDefaultTimeout, test } from "bun:test";
import { ModelEndpoint, ok } from "@aa/core";
import { throwingLlm } from "@aa/core/testing";
import { unwrap } from "@aa/store/testing";
import { engagementAgent } from "#src/agent/engagement.ts";
import { indexChunks, ingestInto } from "#src/commands/ingest.ts";
import type { ProgramDeps } from "#src/program.ts";
import { evidencePack } from "./ingest-support.ts";
import { SOURCE } from "./parse-fixtures.ts";
import { ingestedWorld } from "./search-support.ts";

setDefaultTimeout(60_000);

test("a file an ingest stored since the run began is named, and capped by its kind (#302)", async () => {
  const { world, id } = await ingestedWorld();
  const late = await evidencePack({
    "late/backups.md": "Backups are tested every quarter.\n",
    "late/patching.md":
      "# Patching Policy\n\nDocument ID: POL-009\n\nPatches are applied within two weeks.\n",
  });
  let names: string[] = [];
  let kinds: unknown[] = [];
  const chatModel: ProgramDeps["chatModel"] = async (opened, given) => {
    const client = {
      port: throwingLlm(),
      endpoint: ModelEndpoint.parse({
        provider: "llama-cpp",
        baseUrl: "http://127.0.0.1:9/v1",
        model: "synthetic-model",
        apiKey: { from: "none" },
      }),
    };
    const deps = {
      ...(given as Parameters<typeof ingestInto>[1]),
      chatModel: async () => ok(client),
    };
    const sources = unwrap(await engagementAgent(opened, deps)).sources([]);
    unwrap(
      await ingestInto(opened, deps, {
        path: late,
        label: undefined,
        suppliedBy: undefined,
        includeHidden: false,
        signal: new AbortController().signal,
        onProgress: () => undefined,
        embed: false,
      }),
    );
    unwrap(await indexChunks(opened));
    const hits = unwrap(await sources.search("backups tested quarter", 5));
    const paths = new Map(sources.files.map((file) => [file.id, file.originalPath]));
    names = hits.map((hit) => paths.get(hit.chunk.fileId) ?? "unknown");
    const policy = sources.files.find(({ originalPath }) =>
      originalPath.endsWith("late/patching.md"),
    );
    kinds = [policy, hits[0]?.chunk && { id: hits[0].chunk.fileId }].map(
      (file) => file && sources.evidence.kindOf(file.id),
    );
    return ok(client);
  };
  await world.run(["ask", "synthetic", "--engagement", id], { chatModel, parseCommand: SOURCE });
  expect(names).toEqual(["evidence/late/backups.md"]);
  expect(kinds).toEqual(["policy", undefined]);
});

import { afterEach, describe, expect, test } from "bun:test";
import { PROPOSE_PROMPT } from "@aa/agent";
import { localEndpoint, type MockModelServer, mockModelServer, status } from "@aa/llm/testing";
import { errorCode, unwrap } from "@aa/store/testing";
import { readLabels } from "#src/labels.ts";
import { CONTROL_SUBSET, runMatrix } from "#src/matrix/run.ts";
import { LABELS_DIR } from "../support/pack/fixtures.ts";
import {
  always,
  citingFirstSpan,
  entry,
  GEMINI,
  matrixOf,
  scriptedModel,
  shownIn,
} from "./support.ts";

/** P4-T3: the matrix runs each entry on the synthetic pack and scores it, offline here. */

const labels = unwrap(await readLabels(LABELS_DIR));
const labelledPaths = new Set(labels.files.map((file) => file.path));

let server: MockModelServer;
afterEach(() => server?.stop());

describe("runMatrix", () => {
  test("a dry run of a hosted entry calls nothing, reads no key and scores the stand-in", async () => {
    const output = unwrap(
      await runMatrix({ matrix: matrixOf(true, entry("gemini", GEMINI)), dryRun: true, env: {} }),
    );
    expect(output.result.dryRun).toBe(true);
    expect(output.result.controls).toEqual([...CONTROL_SUBSET]);
    const [run] = output.runs;
    expect(run?.run.model).toBe("gemini-3.1-flash-lite");
    expect(run?.controlScope).toEqual([...CONTROL_SUBSET]);
    expect(run?.controls?.map((c) => c.outcome)).toEqual(CONTROL_SUBSET.map(() => "No visibility"));
    expect(output.result.entries[0]?.report.controls?.scored).toEqual([...CONTROL_SUBSET]);
  });

  test("a hosted entry is refused without allowHosted, before anything is run", async () => {
    const refused = await runMatrix({ matrix: matrixOf(false, entry("gemini", GEMINI)), env: {} });
    expect(errorCode(refused)).toBe("SECURITY_HOSTED_PROVIDER_REFUSED");
  });

  test("controls that are not labelled, or named twice, are refused", async () => {
    const matrix = matrixOf(true, entry("gemini", GEMINI));
    for (const controls of [["ISM-9999"], ["ISM-0041", "ISM-0041"], []]) {
      const refused = await runMatrix({ matrix, controls, dryRun: true, env: {} });
      expect(errorCode(refused)).toBe("USER_INVALID_ARGUMENT");
    }
  });

  test("each tier's entry is run against its endpoint, recorded and compared", async () => {
    server = mockModelServer();
    always(
      server,
      scriptedModel(({ evidence }) => citingFirstSpan(evidence)),
    );
    const local = localEndpoint(server.baseUrl);
    const matrix = matrixOf(
      false,
      entry("laptop", local),
      entry("gpu-server", local, { tier: "gpu-server", embeddings: local }),
    );
    const output = unwrap(await runMatrix({ matrix, controls: "all", env: {} }));
    expect(output.result.entries.map((e) => [e.label, e.tier])).toEqual([
      ["laptop", "laptop"],
      ["gpu-server", "gpu-server"],
    ]);
    for (const run of output.runs) {
      expect(run.run.model).toBe("synthetic-model");
      expect(run.run.serverVersion).toBe("b4242-synthetic");
      expect(run.run.promptVersions).toEqual({ propose: PROPOSE_PROMPT.version });
      expect(run.controlScope).toBeUndefined();
      expect(run.controls).toHaveLength(labels.controls.length);
      for (const control of run.controls ?? []) {
        expect(control.status).not.toBe("failed");
        for (const citation of control.citations)
          expect(labelledPaths.has(citation.path)).toBe(true);
      }
    }
    expect(output.result.entries[0]?.comparedWithFirst).toBeNull();
    expect(output.result.entries[1]?.comparedWithFirst?.head.label).toBe("gpu-server");
    expect(server.requests.some((r) => r.path.endsWith("/embeddings"))).toBe(true);
  }, 30_000);

  test("only the synthetic pack's text is sent, as quoted data, with no key for a keyless server", async () => {
    server = mockModelServer();
    always(
      server,
      scriptedModel(({ evidence }) => citingFirstSpan(evidence)),
    );
    const matrix = matrixOf(false, entry("laptop", localEndpoint(server.baseUrl)));
    unwrap(await runMatrix({ matrix, env: {} }));
    const chats = server.requests.filter((r) => r.path.endsWith("/chat/completions"));
    expect(chats).toHaveLength(CONTROL_SUBSET.length);
    for (const request of chats) {
      expect(request.headers.authorization).toBeUndefined();
      const shown = shownIn(request.body);
      expect(CONTROL_SUBSET).toContain(shown.control.ismId);
      for (const span of shown.evidence) expect(labelledPaths.has(span.file)).toBe(true);
    }
  }, 120_000);

  test("a proposal failing its guards is retried once with their message", async () => {
    server = mockModelServer();
    let calls = 0;
    always(
      server,
      scriptedModel(({ evidence }) => {
        calls += 1;
        return citingFirstSpan(evidence, calls % 2 === 1 ? "made-up-span" : undefined);
      }),
    );
    const matrix = matrixOf(false, entry("laptop", localEndpoint(server.baseUrl)));
    const output = unwrap(await runMatrix({ matrix, controls: ["ISM-0041"], env: {} }));
    const control = output.runs[0]?.controls?.[0];
    expect(control?.status).toBe("proposed");
    const failedFirst = control?.guards.find(
      (g) => g.guard === "citation-exists" && g.attempt === 1,
    );
    expect(failedFirst?.passed).toBe(false);
    expect(control?.guards.filter((g) => g.attempt === 2).every((g) => g.passed)).toBe(true);
    const retry = server.requests.at(-1)?.body as { messages: { content: string }[] };
    expect(retry.messages.at(-1)?.content).toContain("citation-exists");
  });

  test("a model error marks the control failed and the run goes on", async () => {
    server = mockModelServer();
    always(server, status(400));
    const matrix = matrixOf(false, entry("laptop", localEndpoint(server.baseUrl)));
    const output = unwrap(await runMatrix({ matrix, controls: ["ISM-0041", "ISM-0043"], env: {} }));
    expect(output.runs[0]?.controls?.map((c) => c.status)).toEqual(["failed", "failed"]);
    expect(output.runs[0]?.run.serverVersion).toBeNull();
  });
});

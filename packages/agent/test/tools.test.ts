import { describe, expect, test } from "bun:test";
import { AgentToolName, MAX_TOOL_CALLS, PromptVersion } from "@aa/core";
import { AGENT_TOOLS, type AgentSources, sentTracker, toolBox } from "#src/index.ts";
import { pathsOf } from "#src/sources.ts";
import {
  CONFIG,
  CONTROL,
  FILE,
  FINDING,
  fixtureSources,
  ISM,
  memoryLog,
  NOTE,
  POLICY,
  toolCall,
} from "./support.ts";

function box() {
  const { sources, searches } = fixtureSources();
  const sent = sentTracker(PromptVersion.parse("propose@1"));
  const audit = memoryLog();
  const paths = new Map([[FILE.id, FILE.originalPath]]);
  const tools = toolBox(
    { sources, control: CONTROL, paths },
    sent,
    audit.log.append.bind(null, "agent"),
  );
  const call = async (name: string, args?: unknown) => {
    const answer = await tools.call(toolCall(name, args));
    if (!answer.ok) throw new Error(answer.error.message);
    return JSON.parse(answer.value);
  };
  return { tools, sent, audit, searches, call };
}

describe("the read-only tool registry", () => {
  test("offers exactly the six tools of the spec, each with an input schema", () => {
    expect(AGENT_TOOLS.map((tool) => tool.name)).toEqual([...AgentToolName.options]);
    for (const tool of AGENT_TOOLS) expect(tool.description.length).toBeGreaterThan(10);
  });

  test("search_evidence and read_span give spans as quoted data, and their chunks count as sent", async () => {
    const { call, sent, searches } = box();
    const found = await call("search_evidence", { query: "screen lock", limit: 1 });
    expect(found.spans).toEqual([
      { spanId: CONFIG.id, file: FILE.originalPath, text: CONFIG.text },
    ]);
    expect(searches).toEqual(["screen lock"]);
    expect((await call("read_span", { spanId: POLICY.id })).spans[0].text).toBe(POLICY.text);
    expect(await call("read_span", { spanId: "not-a-span" })).toEqual({
      error: expect.any(String),
    });
    expect(sent.context().chunkIds).toEqual([CONFIG.id, POLICY.id]);
  });

  test("a file stored since the run began is named in the spans found in it (#302)", async () => {
    const { sources } = fixtureSources();
    let files: AgentSources["files"] = [];
    const growing = {
      evidence: sources.evidence,
      search: sources.search,
      control: sources.control,
    };
    const live: AgentSources = {
      ...growing,
      findings: sources.findings,
      memory: sources.memory,
      get files() {
        return files;
      },
    };
    const sent = sentTracker(PromptVersion.parse("propose@1"));
    const { log } = memoryLog();
    const scope = { sources: live, control: CONTROL, paths: pathsOf(live) };
    const tools = toolBox(scope, sent, log.append.bind(null, "agent"));
    files = [FILE];
    const answer = await tools.call(toolCall("search_evidence", { query: "lock", limit: 1 }));
    expect(answer.ok && JSON.parse(answer.value).spans[0].file).toBe(FILE.originalPath);
  });

  test("list_files, get_control, get_rule_results and get_memory read the sources", async () => {
    const { call, sent } = box();
    expect((await call("list_files")).files).toEqual([
      { fileId: FILE.id, file: FILE.originalPath, mediaType: "text/plain", parseStatus: "parsed" },
    ]);
    expect((await call("get_control")).control).toMatchObject({
      ismId: ISM,
      guidance: CONTROL.guidance,
    });
    expect(await call("get_control", { ismId: "ISM-9999" })).toEqual({ error: expect.any(String) });
    expect((await call("get_rule_results")).findings).toEqual([
      { ruleId: FINDING.ruleId, kind: FINDING.kind, subject: ISM, detail: FINDING.detail },
    ]);
    expect((await call("get_rule_results", { ismId: "ISM-1111" })).findings).toEqual([]);
    expect((await call("get_memory")).memory).toEqual([
      { kind: "note", text: NOTE.text, ismIds: [ISM] },
    ]);
    expect(sent.memoryItemIds()).toEqual([NOTE.id]);
  });

  test("an unknown tool or bad input is refused without running, and audited", async () => {
    const { call, tools, audit, searches } = box();
    expect((await call("write_file", { path: "x" })).error).toContain("Unknown tool");
    expect((await call("search_evidence", { query: 42 })).error).toContain("input schema");
    expect((await call("read_span", "not json")).error).toContain("input schema");
    expect(searches).toEqual([]);
    expect(tools.used()).toEqual([]);
    expect(audit.entries.map((e) => e.event.payload)).toEqual([
      { ismId: ISM, tool: "unknown", outcome: "refused", results: 0 },
      { ismId: ISM, tool: "search_evidence", outcome: "refused", results: 0 },
      { ismId: ISM, tool: "read_span", outcome: "refused", results: 0 },
    ]);
  });

  test(`the budget is ${MAX_TOOL_CALLS} calls; later calls are refused and run nothing`, async () => {
    const { call, tools, searches } = box();
    for (let n = 0; n < MAX_TOOL_CALLS; n++) await call("search_evidence", { query: `q${n}` });
    expect(tools.remaining()).toBe(0);
    expect((await call("search_evidence", { query: "one more" })).error).toContain("budget");
    expect(searches).toHaveLength(MAX_TOOL_CALLS);
    expect(tools.used()).toHaveLength(MAX_TOOL_CALLS);
  });

  test("a source that fails ends the call with its error, audited as failed", async () => {
    const { sources } = fixtureSources();
    const audit = memoryLog();
    const broken = {
      ...sources,
      search: async () => ({
        ok: false as const,
        error: { code: "INTERNAL_IO" as const, message: "x" },
      }),
    };
    const tools = toolBox(
      { sources: broken, control: CONTROL, paths: new Map() },
      sentTracker(PromptVersion.parse("propose@1")),
      audit.log.append.bind(null, "agent"),
    );
    const answer = await tools.call(toolCall("search_evidence", { query: "lock" }));
    expect(answer.ok ? null : answer.error.code).toBe("INTERNAL_IO");
    expect(audit.entries[0]?.event.payload).toMatchObject({ outcome: "failed" });
  });
});

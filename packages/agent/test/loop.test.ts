import { describe, expect, test } from "bun:test";
import { type AaErrorCode, aaError, err, MAX_TOOL_CALLS, Proposal } from "@aa/core";
import { type AgentLoop, assessControl, assessControls, PROPOSE_PROMPT } from "#src/index.ts";
import {
  CONFIG,
  CONTROL,
  FINDING,
  fixtureLoop,
  GOOD,
  ISM,
  MADE_UP,
  NOTE,
  POLICY,
  toolCall,
} from "./support.ts";

const run = async (...args: Parameters<typeof fixtureLoop>) => {
  const world = fixtureLoop(...args);
  const result = await assessControl(world.loop, ISM);
  return { ...world, result };
};

describe("assessControl: gather, propose, verify, record", () => {
  test("a draft that passes every guard is recorded as a proposal with its verified spans", async () => {
    const { result, recorded, audit, model } = await run([{ draft: GOOD }], { tools: false });
    expect(result.ok).toBe(true);
    expect(recorded).toHaveLength(1);
    const [proposal] = recorded;
    expect(Proposal.safeParse(proposal).success).toBe(true);
    expect(proposal).toMatchObject({
      ismId: ISM,
      status: "proposed",
      outcome: "Effective",
      evidenceQuality: "Good",
      rationale: GOOD.rationale,
      citations: [{ chunkId: CONFIG.id, quote: GOOD.citations[0]?.quote }],
      tools: [],
      memoryItemIds: [NOTE.id],
      model: "synthetic-model",
      promptVersion: PROPOSE_PROMPT.version,
      createdAt: "2026-12-17T02:00:00Z",
    });
    expect(proposal?.guards.every((g) => g.attempt === 1 && g.passed)).toBe(true);
    expect(audit.actions()).toEqual(["agent.gathered", "agent.verified", "agent.proposed"]);
    expect(audit.entries.every((entry) => entry.actor === "agent")).toBe(true);
    expect(model.requests).toHaveLength(1);
  });

  test("the prompt is the versioned prompt, then the gathered material as quoted data", async () => {
    const { model, searches } = await run([{ draft: GOOD }], { tools: false });
    const [request] = model.requests;
    expect(request?.messages[0]).toEqual({ role: "system", content: PROPOSE_PROMPT.text });
    // Room for a reasoning model's thinking before its JSON reply.
    expect(request?.maxTokens).toBe(8192);
    const user = request?.messages[1];
    const data = JSON.parse(user?.role === "user" ? user.content : "{}");
    expect(data.control).toEqual({
      ismId: ISM,
      topic: "Session lock",
      statement: expect.any(String),
    });
    expect(data.ruleFindings).toEqual([
      { ruleId: "FR-43", kind: FINDING.kind, subject: ISM, detail: FINDING.detail },
    ]);
    expect(data.memory).toEqual([{ kind: "note", text: NOTE.text, ismIds: [ISM] }]);
    expect(data.evidence.map((span: { spanId: string }) => span.spanId)).toEqual([
      CONFIG.id,
      POLICY.id,
    ]);
    expect(searches).toEqual([expect.stringContaining("Session lock")]);
    expect(request?.context).toEqual({
      promptVersion: PROPOSE_PROMPT.version,
      chunkIds: [CONFIG.id, POLICY.id],
      memoryItemIds: [NOTE.id],
    });
  });

  test("a guard failure is retried once with the guards' messages", async () => {
    const { recorded, audit, model } = await run([{ draft: MADE_UP }, { draft: GOOD }], {
      tools: false,
    });
    expect(recorded[0]?.status).toBe("proposed");
    expect(model.requests).toHaveLength(2);
    const feedback = model.requests[1]?.messages.at(-1);
    expect(feedback?.role).toBe("user");
    expect(feedback?.content).toContain("citation-exists: Citation 1");
    const failed = recorded[0]?.guards.filter((g) => !g.passed) ?? [];
    expect(failed.map((g) => g.guard)).toEqual([
      "citation-exists",
      "evidence-quality",
      "unsupported-effective",
    ]);
    expect(failed.every((g) => g.attempt === 1 && g.message !== undefined)).toBe(true);
    expect(audit.actions()).toEqual([
      "agent.gathered",
      "agent.verified",
      "agent.verified",
      "agent.proposed",
    ]);
  });

  test("a draft that fails twice is left for the assessor, with no third try", async () => {
    const { recorded, model } = await run(
      [{ draft: MADE_UP }, { draft: MADE_UP }, { draft: GOOD }],
      {
        tools: false,
      },
    );
    expect(model.requests).toHaveLength(2);
    expect(recorded[0]).toMatchObject({
      status: "needs-assessor",
      outcome: "Effective",
      citations: [],
    });
  });

  test("a model error with no draft is recorded as failed; a security refusal records nothing", async () => {
    const failed = await run([{ error: aaError("INTERNAL_MODEL_UNAVAILABLE", "down") }], {
      tools: false,
    });
    expect(failed.recorded[0]).toMatchObject({ status: "failed", guards: [], citations: [] });
    expect(failed.recorded[0]?.outcome).toBeUndefined();

    const refused = await run([{ error: aaError("SECURITY_HOSTED_PROVIDER_REFUSED", "no") }]);
    expect(refused.result.ok).toBe(false);
    expect(refused.recorded).toEqual([]);
    expect(refused.audit.actions()).toEqual(["agent.gathered"]);
  });

  test("a control outside the release is refused before anything is read", async () => {
    const { loop, searches, audit } = fixtureLoop([]);
    const result = await assessControl(loop, "ISM-9999");
    expect(result.ok ? null : result.error.code).toBe("USER_NOT_FOUND");
    expect(searches).toEqual([]);
    expect(audit.entries).toEqual([]);
  });

  test("assessControls gives the model's error when every control's call failed", async () => {
    const down = aaError("INTERNAL_MODEL_UNAVAILABLE", "down");
    const { loop, recorded } = fixtureLoop([{ error: down }, { error: down }], { tools: false });
    const result = await assessControls(loop, [ISM, ISM]);
    expect(result).toEqual({ ok: false, error: down });
    expect(recorded.map((proposal) => proposal.status)).toEqual(["failed", "failed"]);
  });

  test("assessControls is not an error when the model answered for some control", async () => {
    const down = aaError("INTERNAL_MODEL_UNAVAILABLE", "down");
    const { loop } = fixtureLoop([{ error: down }, { draft: GOOD }], { tools: false });
    const result = await assessControls(loop, [ISM, ISM]);
    expect(result.ok && result.value.map((p) => p.status)).toEqual(["failed", "proposed"]);
  });

  test("assessControls with --parallel keeps the controls' order when they finish out of order (BUILD-SPEC Concurrency)", async () => {
    const ids = ["ISM-0001", "ISM-0002", "ISM-0003"];
    const replies = ids.map(() => ({ draft: GOOD }));
    const { loop, recorded } = fixtureLoop(replies, { tools: false, parallel: 3 });
    // Each control's model call waits for the one after it, so they finish last to first.
    const gates = ids.map(() => Promise.withResolvers<void>());
    gates.at(-1)?.resolve();
    const chat = (async (request: Parameters<AgentLoop["llm"]["chat"]>[0]) => {
      const content = request.messages[1]?.content;
      const at = ids.indexOf(
        JSON.parse(typeof content === "string" ? content : "{}").control.ismId,
      );
      await gates[at]?.promise;
      const reply = await loop.llm.chat(request);
      gates[at - 1]?.resolve();
      return reply;
    }) as AgentLoop["llm"]["chat"];
    const parallel: AgentLoop = {
      ...loop,
      llm: { ...loop.llm, chat },
      sources: {
        ...loop.sources,
        control: (ismId) => (ids.includes(ismId) ? { ...CONTROL, ismId } : undefined),
      },
    };
    const result = await assessControls(parallel, ids);
    expect(recorded.map((p) => p.ismId)).toEqual([...ids].reverse());
    expect(result.ok && result.value.map((p) => [p.ismId, p.status])).toEqual(
      ids.map((id) => [id, "proposed"]),
    );
  });

  test("assessControls stops at an error: no control starts after it", async () => {
    const { loop, recorded, model } = fixtureLoop([{ draft: GOOD }, { draft: GOOD }], {
      tools: false,
    });
    const result = await assessControls(loop, [ISM, "ISM-9999", ISM]);
    expect(result.ok ? null : result.error.code).toBe("USER_NOT_FOUND");
    expect(recorded).toHaveLength(1);
    expect(model.requests).toHaveLength(1);
  });

  /** Four controls, two at a time: the first model call ends as `first` once the second stops the run. */
  async function stoppedRun(first: AaErrorCode) {
    const ids = ["ISM-0001", "ISM-0002", "ISM-0003", "ISM-0004"];
    const { loop, recorded, audit } = fixtureLoop([{ draft: GOOD }], { tools: false, parallel: 2 });
    const stop = new AbortController();
    const progress: number[][] = [];
    let calls = 0;
    const chat = (async (request: Parameters<AgentLoop["llm"]["chat"]>[0]) => {
      calls += 1;
      if (calls === 1) {
        const stopped = Promise.withResolvers<void>();
        stop.signal.addEventListener("abort", () => stopped.resolve());
        await stopped.promise;
        return err(aaError(first, "synthetic"));
      }
      const reply = await loop.llm.chat(request);
      stop.abort();
      return reply;
    }) as AgentLoop["llm"]["chat"];
    const result = await assessControls(
      {
        ...loop,
        llm: { ...loop.llm, chat },
        signal: stop.signal,
        onProgress: (...at) => void progress.push(at),
        sources: { ...loop.sources, control: (ismId) => ({ ...CONTROL, ismId }) },
      },
      ids,
    );
    return { result, recorded, audit, calls, progress };
  }

  test("a stop keeps the proposals made: the control it cut short records nothing, and none starts", async () => {
    const { result, recorded, audit, calls, progress } = await stoppedRun("USER_CANCELLED");
    expect(result.ok && result.value.map((p) => p.status)).toEqual(["proposed"]);
    expect(recorded).toHaveLength(1);
    expect(audit.actions().filter((action) => action === "agent.proposed")).toHaveLength(1);
    expect(calls).toBe(2);
    expect(progress).toEqual([[1, 4]]);
  });

  test("a stop never hides a security refusal", async () => {
    const { result } = await stoppedRun("SECURITY_REFUSED");
    expect(result.ok ? null : result.error.code).toBe("SECURITY_REFUSED");
  });

  test("a stop does not hide that the model failed for every control it reached", async () => {
    const down = aaError("INTERNAL_MODEL_UNAVAILABLE", "down");
    const { loop, recorded } = fixtureLoop([{ error: down }], { tools: false });
    const stop = new AbortController();
    const signal = stop.signal;
    const run = { ...loop, signal, onProgress: () => stop.abort() };
    expect(await assessControls(run, [ISM, ISM])).toEqual({ ok: false, error: down });
    expect(recorded.map((proposal) => proposal.status)).toEqual(["failed"]);
  });

  test("a run stopped before it starts asks the model nothing", async () => {
    const { loop, model } = fixtureLoop([{ draft: GOOD }], { tools: false });
    const result = await assessControls({ ...loop, signal: AbortSignal.abort() }, [ISM]);
    expect(result).toEqual({ ok: true, value: [] });
    expect(model.requests).toEqual([]);
  });

  test("assessControls runs each control in turn", async () => {
    const { loop, recorded } = fixtureLoop([{ draft: GOOD }, { draft: GOOD }], { tools: false });
    const result = await assessControls(loop, [ISM, ISM]);
    expect(result.ok && result.value.map((p) => p.status)).toEqual(["proposed", "proposed"]);
    expect(recorded).toHaveLength(2);
  });
});

describe("the read-only tools in the loop", () => {
  test("tool results go back as tool messages and their chunks are named in the next call", async () => {
    const turns = [
      { tools: [toolCall("read_span", { spanId: POLICY.id }), toolCall("get_rule_results")] },
      { draft: GOOD },
    ];
    const { recorded, audit, model } = await run(turns, {
      sources: {
        ...fixtureLoop([]).loop.sources,
        search: async () => ({ ok: true, value: [{ chunk: CONFIG, score: 1, spans: [] }] }),
      },
    });
    expect(recorded[0]).toMatchObject({
      status: "proposed",
      tools: ["read_span", "get_rule_results"],
    });
    expect(model.requests[0]?.tools?.length).toBe(6);
    expect(model.requests[0]?.context?.chunkIds).toEqual([CONFIG.id]);
    expect(model.requests[1]?.context?.chunkIds).toEqual([CONFIG.id, POLICY.id]);
    const tools = model.requests[1]?.messages.filter((m) => m.role === "tool") ?? [];
    expect(tools).toHaveLength(2);
    expect(JSON.parse(tools[0]?.content ?? "{}").spans[0].text).toBe(POLICY.text);
    expect(audit.actions()).toEqual([
      "agent.gathered",
      "agent.tool_called",
      "agent.tool_called",
      "agent.verified",
      "agent.proposed",
    ]);
  });

  test(`the model gets at most ${MAX_TOOL_CALLS} tool calls, then must reply`, async () => {
    const turns = Array.from({ length: 8 }, () => ({ tools: [toolCall("list_files")] }));
    const { recorded, model, audit } = await run([
      ...turns.slice(0, MAX_TOOL_CALLS),
      { draft: GOOD },
    ]);
    expect(recorded[0]?.tools).toHaveLength(MAX_TOOL_CALLS);
    const last = model.requests.at(-1);
    expect(last?.tools).toBeUndefined();
    expect("schema" in (last ?? {})).toBe(true);
    const calls = audit.entries.filter((e) => e.event.action === "agent.tool_called");
    expect(calls).toHaveLength(MAX_TOOL_CALLS);
  });

  test("a plain reply that is a proposal needs no structured call", async () => {
    const { model, recorded } = await run([{ draft: GOOD }]);
    expect(model.requests).toHaveLength(1);
    expect(model.requests[0]?.tools?.length).toBe(6);
    expect(recorded[0]?.status).toBe("proposed");
  });
});

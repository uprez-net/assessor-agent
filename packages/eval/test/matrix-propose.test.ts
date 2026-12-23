import { describe, expect, test } from "bun:test";
import { PROPOSE_PROMPTS, type VersionedPrompt } from "@aa/agent";
import { aaError, type ControlLabel, err, type LlmPort } from "@aa/core";
import type { GuardEvidence } from "@aa/guards";
import { chunkRecord, evidenceRecord } from "@aa/store/testing";
import { proposeControl } from "#src/matrix/propose.ts";

/**
 * The tuning matrix sends each proposal prompt the evidence it was written for (#272): propose@2
 * and later get each span's page and context header, as `aa map` sends them; propose@1 the text.
 */
const file = evidenceRecord("policies/lock.md");
const chunk = { ...chunkRecord(file.id, "Sessions lock after 15 minutes of inactivity."), page: 2 };
const CONTEXT = "File: policies/lock.md | Section: Sessions";
const hit = { chunk, score: 1, spans: [], context: CONTEXT };
const control = { ismId: "ISM-0428", topic: "Session lock" } as ControlLabel;

async function sentEvidence(prompt: VersionedPrompt): Promise<unknown> {
  const sent: string[] = [];
  const chat = (async (request: { readonly messages: readonly { content: unknown }[] }) => {
    sent.push(String(request.messages[1]?.content));
    return err(aaError("INTERNAL_MODEL_UNAVAILABLE", "synthetic outage"));
  }) as unknown as LlmPort["chat"];
  const llm = { chat } as LlmPort;
  const paths = new Map([[file.id, file.originalPath]]);
  await proposeControl({ chat: llm, prompt, evidence: {} as GuardEvidence, paths }, control, [hit]);
  return JSON.parse(sent[0] ?? "{}").evidence;
}

describe("the matrix's proposal question", () => {
  test("propose@1 gets each span's text alone", async () => {
    expect(await sentEvidence(PROPOSE_PROMPTS[0] as VersionedPrompt)).toEqual([
      { spanId: chunk.id, file: file.originalPath, text: chunk.text },
    ]);
  });

  test("propose@2 gets each span's page and context header too", async () => {
    expect(await sentEvidence(PROPOSE_PROMPTS[1] as VersionedPrompt)).toEqual([
      { spanId: chunk.id, file: file.originalPath, page: 2, context: CONTEXT, text: chunk.text },
    ]);
  });
});

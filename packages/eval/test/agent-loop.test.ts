import { describe, expect, test } from "bun:test";
import { assessControls, engagementSources } from "@aa/agent";
import { type Control, type IsmId, Proposal, systemClock } from "@aa/core";
import { listMemory } from "@aa/memory";
import { RULES, runRules } from "@aa/rules";
import { evidenceSearch, openKeywordIndex } from "@aa/search";
import { PROPOSALS_TABLE } from "@aa/store";
import { unwrap } from "@aa/store/testing";
import { smokeScope } from "#src/index.ts";
import { ingestPack, type PackRun } from "./rules/pack-engagement.ts";
import { stubAnswers } from "./smoke/pack-plan.ts";
import { stubModel } from "./smoke/stub-model.ts";

/**
 * The agent loop (P5-T3) over the ingested synthetic pack, end to end: the real store, keyword
 * search, engagement memory, the rules' findings, the guards and the audit log, with the smoke
 * run's stub model. Each proposal goes into the store's proposals table; nothing else is written.
 */

const CONTROLS = 6;

/** The labelled controls as the engagement's release would hold them, worded from the labels. */
const controlsOf = (pack: PackRun, ids: readonly IsmId[]): Control[] =>
  pack.labels.controls
    .filter((label) => ids.includes(label.ismId))
    .map((label) => ({
      ismId: label.ismId,
      revision: 1,
      updated: "Dec-26",
      statement: label.topic,
      guidance: "",
      applicability: ["NC"],
      essentialEight: [],
      family: "Synthetic guideline",
      topic: label.topic,
    }));

describe("the agent loop on the synthetic pack", () => {
  test("records one proposal per control in the store, and never a decision", async () => {
    // Ingested in the test: the pack's data root is removed when the scope that made it ends.
    const pack = await ingestPack();
    const smoke = smokeScope(pack.labels);
    const scope = smoke.slice(0, CONTROLS);
    const { store, session, log } = pack.engagement;
    const keyword = unwrap(await openKeywordIndex(store, session));
    unwrap(await keyword.sync());
    const findings = unwrap(await runRules(RULES, pack.input)).flatMap((output) => output.findings);
    const sources = engagementSources({
      store,
      search: evidenceSearch(store, session, keyword, null),
      embedding: { reason: "not_configured" },
      files: () => pack.input.documents.map((document) => document.file),
      controls: controlsOf(pack, scope),
      findings,
      kinds: new Map(),
    });
    const memoryBefore = unwrap(await listMemory(store));
    const proposals = unwrap(
      await assessControls(
        {
          llm: stubModel(stubAnswers(pack, smoke)),
          sources,
          log,
          record: (proposal) => store.insert(PROPOSALS_TABLE, proposal),
          clock: systemClock,
          model: "stub",
        },
        scope,
      ),
    );

    expect(proposals.map((p) => p.ismId)).toEqual(scope);
    expect(proposals.every((p) => Proposal.safeParse(p).success)).toBe(true);
    const stored = unwrap(await store.list(PROPOSALS_TABLE));
    expect(stored.sort((a, b) => a.id.localeCompare(b.id))).toEqual(proposals);
    // The stub's faulty first drafts (every fourth control from the second) are retried and fixed.
    expect(proposals.map((p) => p.status)).toEqual(scope.map(() => "proposed"));
    const retried = proposals.filter((p) => p.guards.some((g) => g.attempt === 2));
    expect(retried.map((p) => p.ismId)).toEqual([1, 5].map((index) => scope[index] as IsmId));
    expect(unwrap(await listMemory(store))).toEqual(memoryBefore);
  }, 60_000);
});

import { describe, expect, test } from "bun:test";
import { readdir } from "node:fs/promises";
import { join } from "node:path";
import { fixtureAssets } from "@aa/controls/testing";
import { DecisionId, ExportReport } from "@aa/core";
import { sha256Digest } from "@aa/crypto";
import { loadDecidedControls } from "@aa/export";
import { DECISIONS_TABLE } from "@aa/store";
import { unwrap } from "@aa/store/testing";
import { renderExportText } from "#src/commands/export.ts";
import { auditTrail, jsonErrorCode, newWorld, withOpened } from "./engagement-support.ts";
import { runAa } from "./run-aa.ts";

/** One engagement made with `aa init`; its controls in scope, by ISM id. */
const world = await newWorld();
const { engagementId: id } = await world.init();
const source = { assets: fixtureAssets("2000.01", "2000.06"), digest: sha256Digest };
const inScope = await withOpened(world, id, async ({ store }) => {
  const decided = unwrap(await loadDecidedControls(store, source));
  return decided.undecided;
});

/** Records the assessor's own outcome for `ismId` (synthetic, guardrail 6). */
const decide = (
  ismId: string,
  rationale = "Synthetic: no evidence of the control in the handover.",
) =>
  withOpened(world, id, async ({ store }) => {
    const decision = {
      id: DecisionId.generate(),
      ismId,
      action: "edit" as const,
      outcome: "Not implemented" as const,
      rationale,
      assessor: "Synthetic Assessor",
      at: "2026-12-17T05:00:00Z",
    };
    unwrap(await store.insert(DECISIONS_TABLE, decision));
  });

const exportRun = (...args: string[]) => world.run(["export", "--engagement", id, ...args]);

describe("aa export (end to end, in process)", () => {
  test("refuses with nothing decided (exit 1)", async () => {
    const run = await exportRun("--json");
    expect(run.code).toBe(1);
    expect(jsonErrorCode(run)).toBe("USER_CONFLICT");
  });

  test("refuses while controls in scope are undecided, unless --partial", async () => {
    const [first] = inScope;
    if (first === undefined) throw new Error("the fixture baseline is empty");
    await decide(first);
    const refused = await exportRun();
    expect(refused.code).toBe(1);
    expect(refused.stderr).toContain("--partial");
    const out = join(world.dataRoot, "deliverables");
    const run = await exportRun("--partial", "--out", out, "--json");
    expect(run.code).toBe(0);
    const report = ExportReport.parse(JSON.parse(run.stdout));
    expect(report).toMatchObject({ rows: 1, undecided: inScope.length - 1, written: true });
    expect((await readdir(out)).toSorted()).toEqual([
      "controls-matrix.csv",
      "controls-matrix.xlsx",
      "report-draft.docx",
      "report-draft.md",
    ]);
    const draft = await Bun.file(join(out, "report-draft.md")).text();
    expect(draft).toContain(`| ${first} | Not implemented | Synthetic: no evidence`);
    expect(draft).toContain("## 8.1 Assessment of ISM guidelines");
    const csv = await Bun.file(join(out, "controls-matrix.csv")).text();
    expect(csv).toContain(`\r\n${first},`);
    for (const other of inScope.slice(1)) expect(csv).not.toContain(other);
    const actions = (await auditTrail(world, id)).map((entry) => entry.action);
    const stored = actions.lastIndexOf("export.stored");
    expect(stored).toBeGreaterThan(0);
    expect(actions[stored + 1]).toBe("export.written");
  });

  test("a secret in a justification stops the export with exit 2 (FR-49, SR-10)", async () => {
    const [first] = inScope;
    if (first === undefined) throw new Error("the fixture baseline is empty");
    await decide(first, "Synthetic: the admin password: Synth3tic!Pass9 is shared.");
    const run = await exportRun("--partial", "--json");
    expect(run.code).toBe(2);
    expect(jsonErrorCode(run)).toBe("SECURITY_REFUSED");
    await decide(first);
  });

  test("with every control decided, stores without --partial and keeps it encrypted", async () => {
    for (const ismId of inScope.slice(1)) await decide(ismId);
    const run = await exportRun();
    expect(run.code).toBe(0);
    expect(run.stdout).toContain(`decided controls`);
    expect(run.stdout).toContain("Stored encrypted in the engagement");
  });

  test("--degree states the assessment's degree in the report and the audit entry (#225)", async () => {
    const out = join(world.dataRoot, "with-degree");
    const run = await exportRun("--degree", "Focused", "--out", out, "--json");
    expect(run.code).toBe(0);
    expect(ExportReport.parse(JSON.parse(run.stdout)).degree).toBe("Focused");
    const draft = await Bun.file(join(out, "report-draft.md")).text();
    expect(draft).toContain(
      "carried out to the Focused degree of the IRAP Common Assessment Framework",
    );
    const entries = await auditTrail(world, id);
    const stored = entries.findLast((entry) => entry.action === "export.stored");
    expect(stored?.payload).toMatchObject({ degree: "Focused" });
    // Commander refuses a degree outside the list before anything runs (in a child: it exits).
    const wrong = await runAa(["export", "--engagement", id, "--degree", "Thorough"]);
    expect(wrong.code).toBe(1);
    expect(wrong.stderr).toContain("Allowed choices are Basic, Focused, Comprehensive");
  });

  test("the text names what was left out and the marking", () => {
    const text = renderExportText({
      engagementId: id,
      ismVersion: "2000.06",
      label: "OS",
      rows: 2,
      undecided: 3,
      partial: true,
      files: ["controls-matrix.csv", "controls-matrix.xlsx"],
      written: true,
      redactions: [
        {
          ismId: "ISM-9001",
          field: "justification",
          kind: "personal-information",
          what: "mobile number",
        },
        { ismId: "ISM-9002", field: "remediation", kind: "personal-information", what: "name" },
      ],
      unjustified: ["ISM-9003", "ISM-9004"],
    });
    expect(text).toContain("  check       ISM-9001: its justification holds a mobile number\n");
    expect(text).toContain("  check       ISM-9002: its recommended remediation holds a name\n");
    expect(text).toContain(
      "  justify     ISM-9003, ISM-9004: no written justification; add one with an edit in aa review\n",
    );
    expect(text).toContain("  left out    3 controls in scope with no decision yet\n");
    expect(text).toContain("  marking     OFFICIAL: Sensitive\n");
    expect(text).toContain("Written in clear to the new folder given with --out");
  });
});

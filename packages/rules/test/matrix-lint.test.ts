import { describe, expect, test } from "bun:test";
import type { LintRuleSet } from "@aa/core";
import { unwrap } from "@aa/store/testing";
import { lintErrors, matrixLint } from "#src/rules/matrix-lint.ts";
import { workbook } from "./support.ts";

const HEADER = [
  "Control",
  "Implementation status",
  "Evidence",
  "Evidence quality",
  "Justification",
];
const COPIED = "Accounts are disabled automatically after 45 days of inactivity.";

const annex = (...rows: string[][]) => ({
  documents: [workbook("annex.xlsx", [[1, [HEADER, ...rows]]])],
});

const run = async (input: ReturnType<typeof annex>, lintRules?: LintRuleSet) =>
  unwrap(await matrixLint.run(lintRules === undefined ? input : { ...input, lintRules }));

describe("FR-48 matrix lint", () => {
  test("a clean matrix has nothing to report", async () => {
    const output = await run(annex(["ISM-0001", "Effective", "POL-001", "Good", "Approved."]));
    expect(output.rows).toEqual([]);
    expect(output.findings).toEqual([]);
    expect(lintErrors(output)).toBe(0);
  });

  test("finds each built-in problem with its quote and severity", async () => {
    const output = await run(
      annex(
        ["ISM-0001", "Effective", "POL-001", "Good", ""],
        ["ISM-0002", "Effective", "Screenshot", "Poor", COPIED],
        ["ISM-0003", "effective", "POL-001", "Good", COPIED],
        ["ism 0004", "Compliant", "POL-001", "Good", "Fine."],
      ),
    );
    expect(output.findings.map((f) => [f.kind, f.subject, f.quotes.map((q) => q.quote)])).toEqual([
      ["no-justification", "ISM-0001", []],
      ["effective-on-poor-evidence", "ISM-0002", ["Poor"]],
      ["inconsistent-term", "ISM-0003", ["effective"]],
      ["inconsistent-term", "ISM-0004", ["Compliant"]],
      ["copied-justification", "ISM-0003", [COPIED]],
      ["malformed-id", "ISM-0004", ["ism 0004"]],
    ]);
    expect(output.findings[4]?.detail).toBe(
      "The same justification is copied from the ISM-0002 row.",
    );
    expect(output.rows.map((row) => row.severity)).toEqual([
      "error",
      "error",
      "error",
      "error",
      "warning",
      "error",
    ]);
    expect(lintErrors(output)).toBe(5);
  });

  test("a firm's rule set changes severities, switches checks off and adds its own", async () => {
    const input = annex(
      ["ISM-0001", "Effective", "Screenshot", "Good", "Seen on site."],
      ["1002", "Not implemented", "Screenshot", "Good", "Planned."],
    );
    const output = await run(input, {
      severities: { "malformed-id": "warning", "no-justification": "off" },
      checks: [
        {
          id: "cites-document",
          column: "evidence",
          pattern: "^[A-Z]{2,5}-\\d{3}$",
          when: "does-not-match",
          outcomes: ["Effective"],
          severity: "error",
          message: "An Effective row cites no document.",
        },
      ],
    });
    expect(output.rows.map((row) => [row.check, row.severity, row.ismId])).toEqual([
      ["malformed-id", "warning", "ISM-1002"],
      ["cites-document", "error", "ISM-0001"],
    ]);
    expect(output.findings[1]).toMatchObject({
      ruleId: "FR-48",
      kind: "cites-document",
      quotes: [{ path: "annex.xlsx", quote: "Screenshot" }],
      detail: "An Effective row cites no document.",
    });
  });

  test("an id it cannot read as a control is reported as written", async () => {
    const output = await run(annex(["R-15", "Effective", "POL-001", "Good", "Fine."]));
    expect(output.findings.map((f) => [f.kind, f.subject])).toEqual([["malformed-id", "R-15"]]);
  });

  test("ASD's annex words are outcomes too, and its principle rows are not malformed ids", async () => {
    // #225: an annex in ASD's December 2026 template grades with its own Assessment Outcome list.
    const output = await run(
      annex(
        ["ISM-0001", "Fully Effective", "POL-001", "Good", "Seen in the policy."],
        ["ISM-0002", "Fully Effective", "Screenshot", "Poor", "A screenshot of the setting."],
        ["ISM-0003", "not effective", "POL-001", "Good", "MFA is off for admins."],
        ["GOV-01", "Partially Effective", "POL-002", "Good", "Roles are partly assigned."],
        ["ISM-0004", "Not Assessed", "POL-003", "Fair", "Out of this assessment's scope."],
        ["ISM-0005", "Not Applicable", "POL-004", "Fair", "The system has no wireless network."],
        ["ISM-0006", "not assessed", "POL-005", "Fair", "Deferred to the next assessment."],
      ),
    );
    expect(output.findings.map((f) => [f.kind, f.subject, f.quotes.map((q) => q.quote)])).toEqual([
      ["effective-on-poor-evidence", "ISM-0002", ["Poor"]],
      ["inconsistent-term", "ISM-0003", ["not effective"]],
      ["inconsistent-term", "ISM-0006", ["not assessed"]],
    ]);
    expect(output.findings[1]?.detail).toBe(
      "not effective is written Not Effective in ASD's annex template.",
    );
    expect(output.findings[2]?.detail).toBe(
      "not assessed is written Not assessed in the assessment framework.",
    );
  });

  test("ASD's cloud controls matrix writes the framework's words in title case, and they pass (#225)", async () => {
    const output = await run(
      annex(
        ["ISM-0001", "Alternate Control", "POL-001", "Good", "A steering committee covers this."],
        ["ISM-0002", "No Visibility", "POL-002", "Good", "The provider gave no evidence."],
        ["ISM-0003", "Not Implemented", "POL-003", "Good", "Logging is not yet set up."],
        ["ISM-0004", "ALTERNATE CONTROL", "POL-004", "Good", "Covered by a manual review."],
      ),
    );
    expect(output.findings.map((f) => [f.kind, f.subject, f.quotes.map((q) => q.quote)])).toEqual([
      ["inconsistent-term", "ISM-0004", ["ALTERNATE CONTROL"]],
    ]);
  });

  test("an exported workbook's annex sheet repeats no control and copies no one's text (#225)", async () => {
    // `aa export` writes each control on the matrix sheet, then again on the annex sheet.
    const exported = {
      documents: [
        workbook("controls-matrix.xlsx", [
          [
            1,
            [
              HEADER,
              ["ISM-0001", "Effective", "POL-001", "Good", COPIED],
              ["ISM-0002", "Effective", "POL-002", "Good", "Seen on site."],
            ],
          ],
          [
            2,
            [
              ["Identifier", "Assessment Outcome", "Assessment Comments"],
              ["ISM-0001", "Effective", COPIED],
              ["ISM-0002", "Effective", "Seen on site."],
            ],
          ],
        ]),
      ],
    };
    const output = await run(exported, {
      checks: [
        {
          id: "cites-document",
          column: "evidence",
          pattern: "^[A-Z]{2,5}-\\d{3}$",
          when: "does-not-match",
          outcomes: ["Effective"],
          severity: "error",
          message: "An Effective row cites no document.",
        },
      ],
    });
    expect(output.findings).toEqual([]);
  });

  test("an assessed sheet is linted even when an earlier sheet only lists its controls (#225)", async () => {
    const output = await run({
      documents: [
        workbook("controls.xlsx", [
          [
            1,
            [
              ["Control", "Topic"],
              ["ISM-0001", "Access"],
            ],
          ],
          [2, [HEADER, ["ISM-0001", "Effective", "POL-001", "Good", ""]]],
        ]),
      ],
    });
    expect(output.findings.map((finding) => [finding.kind, finding.subject])).toEqual([
      ["no-justification", "ISM-0001"],
    ]);
  });

  test("a later sheet that assesses a control again is linted too (#225)", async () => {
    const output = await run({
      documents: [
        workbook("controls.xlsx", [
          [1, [HEADER, ["ISM-0001", "Effective", "POL-001", "Good", "Seen on site."]]],
          [2, [HEADER, ["ISM-0001", "Effective", "Screenshot", "Poor", "Looked fine."]]],
        ]),
      ],
    });
    expect(output.findings.map((finding) => [finding.kind, finding.subject])).toEqual([
      ["effective-on-poor-evidence", "ISM-0001"],
    ]);
    expect(lintErrors(output)).toBe(1);
  });

  test("a blank outcome on a later sheet is still linted after a listing sheet (#225)", async () => {
    const output = await run(
      {
        documents: [
          workbook("controls.xlsx", [
            [
              1,
              [
                ["Control", "Topic"],
                ["ISM-0001", "Access"],
              ],
            ],
            [2, [HEADER, ["ISM-0001", "", "", "", ""]]],
          ]),
        ],
      },
      {
        checks: [
          {
            id: "cites-document",
            column: "evidence",
            pattern: "^[A-Z]{2,5}-\\d{3}$",
            when: "does-not-match",
            severity: "warning",
            message: "The row cites no document.",
          },
        ],
      },
    );
    expect(output.findings.map((finding) => [finding.kind, finding.subject])).toEqual([
      ["cites-document", "ISM-0001"],
    ]);
  });

  test("a control written twice is not copied from itself", async () => {
    const output = await run(
      annex(
        ["ISM-0001", "Effective", "POL-001", "Good", COPIED],
        ["ISM-0001", "Effective", "POL-001", "Good", COPIED],
      ),
    );
    expect(output.findings.map((finding) => finding.kind)).not.toContain("copied-justification");
  });

  test("an invalid rule set is refused, not half applied", async () => {
    const result = await matrixLint.run({
      ...annex(),
      lintRules: { checks: [{ id: "x", column: "evidence", pattern: "(" }] } as never,
    });
    expect(result.ok).toBe(false);
    if (!result.ok) expect(result.error.code).toBe("USER_INVALID_ARGUMENT");
  });
});

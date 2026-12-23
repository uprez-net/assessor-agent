import { describe, expect, test } from "bun:test";
import { unwrap } from "@aa/store/testing";
import { controlIdColumn, proposeColumnMapping } from "#src/control-columns.ts";
import { controlMatrix } from "#src/rules/control-matrix.ts";
import { document, inputOf, workbook } from "./support.ts";

const row = (...cells: string[]) => cells;

const CSV = { file: { mediaType: "text/csv" }, cellRange: "A1:C9" } as const;

const HEADER = row("Control", "Topic", "Implementation status", "Implementation statement");

describe("proposed column mapping", () => {
  test("the annex's own headers map to every field", () => {
    expect(
      proposeColumnMapping([
        "Control",
        "Topic",
        "Implementation status",
        "Implementation statement",
        "Evidence",
        "Evidence quality",
        "Justification",
      ]),
    ).toEqual({
      controlId: "Control",
      title: "Topic",
      status: "Implementation status",
      statement: "Implementation statement",
      evidence: "Evidence",
      quality: "Evidence quality",
      justification: "Justification",
    });
  });

  test("ASD's December 2026 annex template reads its outcome and comments, not its status", () => {
    // #225: the template's Implementation Status says whether a control is in place, while its
    // Assessment Outcome is the assessor's finding. The outcome is the one the matrix grades.
    expect(
      proposeColumnMapping([
        "Guideline",
        "Section",
        "Topic",
        "Identifier",
        "Revision",
        "Updated",
        "NC",
        "OS",
        "P",
        "S",
        "TS",
        "Description",
        "Responsibility",
        "Implementation Status",
        "Implementation Source",
        "Assessment Outcome",
        "Assessment Comments",
      ]),
    ).toMatchObject({
      controlId: "Identifier",
      title: "Topic",
      status: "Assessment Outcome",
      justification: "Assessment Comments",
    });
  });

  test("other layouts map by the words their headers use", () => {
    expect(
      proposeColumnMapping([
        "Ref",
        "ISM Control ID",
        "Control title",
        "Client statement of implementation",
        "Assessment outcome",
        "Evidence ref",
        "Notes",
      ]),
    ).toEqual({
      controlId: "ISM Control ID",
      title: "Control title",
      statement: "Client statement of implementation",
      status: "Assessment outcome",
      evidence: "Evidence ref",
    });
  });

  test("ASD's cloud controls matrix: the first Comments column is the justification (#225)", () => {
    const ccm = [
      "Guideline",
      "Topic",
      "Identifier",
      "Description",
      "Provider Responsibility",
      "Implementation Status",
      "Comments",
      "Consumer Responsibility",
      "Consumer Implementation Required",
      "Comments",
    ];
    expect(proposeColumnMapping(ccm)).toEqual({
      controlId: "Identifier",
      title: "Topic",
      status: "Implementation Status",
      justification: "Comments",
    });
    expect(controlIdColumn(ccm)).toBe(2);
    // A sheet that names its justification keeps that column, wherever Comments stands.
    expect(
      proposeColumnMapping(["Control", "Comments", "Status", "Justification"]).justification,
    ).toBe("Justification");
  });

  test("a plain ID column is not taken for control ids", () => {
    expect(proposeColumnMapping(["ID", "Asset", "Owner"]).controlId).toBeUndefined();
  });
});

describe("FR-42 client control matrix", () => {
  test("reads each control once across overlapping chunks, flagging ids it normalised", async () => {
    const annex = workbook(
      "annex.csv",
      [
        [1, [HEADER, row("ISM-1507", "Privileged access", "Effective", "Approved by the owner.")]],
        [
          1,
          [
            row("ISM-1507", "Privileged access", "Effective", "Approved by the owner."),
            row("ism 0974", "MFA", "Effective", "All users use MFA."),
            row("41", "SSP", "Not implemented"),
          ],
        ],
      ],
      CSV,
    );
    const output = unwrap(await controlMatrix.run(inputOf(annex)));
    expect(output.rows).toEqual([
      {
        path: "annex.csv",
        ismId: "ISM-1507",
        writtenAs: "ISM-1507",
        mapping: "proposed",
        title: "Privileged access",
        status: "Effective",
        statement: "Approved by the owner.",
      },
      {
        path: "annex.csv",
        ismId: "ISM-0974",
        writtenAs: "ism 0974",
        mapping: "proposed",
        title: "MFA",
        status: "Effective",
        statement: "All users use MFA.",
      },
      {
        path: "annex.csv",
        ismId: "ISM-0041",
        writtenAs: "41",
        mapping: "proposed",
        title: "SSP",
        status: "Not implemented",
      },
    ]);
    expect(output.findings).toEqual([
      {
        ruleId: "FR-42",
        kind: "id-normalised",
        subject: "ISM-0974",
        paths: ["annex.csv"],
        quotes: [{ path: "annex.csv", quote: "ism 0974" }],
        detail: 'Written as "ism 0974"; normalises to ISM-0974.',
      },
      {
        ruleId: "FR-42",
        kind: "id-normalised",
        subject: "ISM-0041",
        paths: ["annex.csv"],
        quotes: [{ path: "annex.csv", quote: "41" }],
        detail: 'Written as "41"; normalises to ISM-0041.',
      },
    ]);
    expect(output.table.headers[0]).toBe("Control");
  });

  test("reads every sheet of a workbook with its own header row", async () => {
    const book = workbook(
      "controls.xlsx",
      [
        [1, [["Cover"], ["Prepared for the assessor"]]],
        [2, [["Gaps"], row("Control ID", "Outcome"), row("ISM-0430", "Effective")]],
        [3, [row("ISM control", "Status"), row("ISM-1511", "Implemented")]],
      ],
      { cellRange: "A1:C9" },
    );
    const output = unwrap(await controlMatrix.run(inputOf(book)));
    expect(output.rows.map((r) => [r.ismId, r.status])).toEqual([
      ["ISM-0430", "Effective"],
      ["ISM-1511", "Implemented"],
    ]);
  });

  test("an exported workbook gives one row per control; a standalone annex keeps its own (#225)", async () => {
    const annexSheet = [
      row("Identifier", "Assessment Outcome", "Assessment Comments"),
      row("ISM-0430", "Effective", "Seen on site."),
      row("ISM-1511", "Not effective", "No record kept."),
    ];
    const exported = workbook(
      "controls-matrix.xlsx",
      [
        [
          1,
          [
            row("Control", "Implementation status", "Evidence"),
            row("ISM-0430", "Effective", "POL-001"),
          ],
        ],
        [2, annexSheet],
      ],
      { cellRange: "A1:C9" },
    );
    const output = unwrap(await controlMatrix.run(inputOf(exported)));
    expect(output.rows.map((r) => [r.ismId, r.status])).toEqual([
      ["ISM-0430", "Effective"],
      ["ISM-1511", "Not effective"],
    ]);
    const standalone = workbook("annex.xlsx", [[1, annexSheet]], { cellRange: "A1:C9" });
    const alone = unwrap(await controlMatrix.run(inputOf(standalone)));
    expect(alone.rows.map((r) => [r.ismId, r.status])).toEqual([
      ["ISM-0430", "Effective"],
      ["ISM-1511", "Not effective"],
    ]);
  });

  test("a sheet that only lists controls does not hide the sheet that assesses them (#225)", async () => {
    const book = workbook(
      "controls.xlsx",
      [
        [1, [row("Control", "Topic"), row("ISM-0430", "Access"), row("ISM-1511", "Backups")]],
        [2, [row("Control", "Outcome"), row("ISM-0430", "Effective")]],
      ],
      { cellRange: "A1:C9" },
    );
    const output = unwrap(await controlMatrix.run(inputOf(book)));
    expect(output.rows.map((r) => [r.ismId, r.status ?? ""])).toEqual([
      ["ISM-1511", ""],
      ["ISM-0430", "Effective"],
    ]);
  });

  test("a sheet with an outcome column beats a listing even when the outcome is blank (#225)", async () => {
    const book = workbook(
      "controls.xlsx",
      [
        [1, [row("Control", "Topic"), row("ISM-0430", "Access")]],
        [2, [row("Control", "Outcome", "Evidence"), row("ISM-0430", "", "POL-001")]],
      ],
      { cellRange: "A1:C9" },
    );
    const output = unwrap(await controlMatrix.run(inputOf(book)));
    expect(output.rows.map((r) => [r.ismId, r.evidence ?? ""])).toEqual([["ISM-0430", "POL-001"]]);
  });

  test("a row with one filled cell does not end a sheet's table", async () => {
    const rows = [
      HEADER,
      row("ISM-1507", "Privileged access", "Effective"),
      ["Reviewed quarterly"],
      row("ISM-0974", "MFA", "Effective"),
    ];
    const annex = workbook("annex.csv", [[1, rows]], CSV);
    const output = unwrap(await controlMatrix.run(inputOf(annex)));
    expect(output.rows.map((r) => r.ismId)).toEqual(["ISM-1507", "ISM-0974"]);
  });

  test("skips sheets and prose that are not control matrices", async () => {
    const assets = workbook("assets.csv", [[1, [row("ID", "Asset"), row("1", "web-01")]]], CSV);
    const unprefixed = workbook(
      "plain.csv",
      [[1, [row("Control", "Topic"), row("1507", "x")]]],
      CSV,
    );
    const prose = document("policy.md", [
      [HEADER, row("ISM-1507", "Privileged access")].map((cells) => cells.join("\t")).join("\n"),
    ]);
    const output = unwrap(await controlMatrix.run(inputOf(assets, unprefixed, prose)));
    expect(output.rows).toEqual([]);
    expect(output.findings).toEqual([]);
  });

  test("reads with the mapping the assessor confirmed, even unprefixed ids", async () => {
    const plain = workbook(
      "plain.csv",
      [[1, [row("Ref", "Control", "What we do"), row("R1", "1507", "Approve requests")]]],
      CSV,
    );
    const columnMappings = [
      { path: "plain.csv", columns: { controlId: "Control", statement: "What we do" } },
    ];
    const output = unwrap(await controlMatrix.run({ ...inputOf(plain), columnMappings }));
    expect(output.rows).toEqual([
      {
        path: "plain.csv",
        ismId: "ISM-1507",
        writtenAs: "1507",
        mapping: "confirmed",
        statement: "Approve requests",
      },
    ]);
  });

  test("records that the rules engine produced it (FR-50)", () => {
    expect(controlMatrix.engine).toEqual({ kind: "rules", ruleId: "FR-42", version: 1 });
  });
});

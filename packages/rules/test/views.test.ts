import { describe, expect, test } from "bun:test";
import { join } from "node:path";
import { ok } from "@aa/core";
import { unwrap } from "@aa/store/testing";
import { readXlsx } from "hucre";
import { defineRule } from "#src/rule.ts";
import { evidenceRegister } from "#src/rules/evidence-register.ts";
import { redactionCheck } from "#src/rules/redaction-check.ts";
import { runTask } from "#src/run.ts";
import { toMarkdown } from "#src/views/markdown.ts";
import { toXlsx } from "#src/views/xlsx.ts";
import { document, frontPage, inputOf } from "./support.ts";

const GOLDEN = join(import.meta.dir, "fixtures", "views.md");

const INPUT = inputOf(
  document(
    "policies/backup-policy.docx",
    [
      frontPage("Backup Policy", {
        "Document ID": "POL-005",
        Version: "0.3",
        Status: "DRAFT - not approved",
      }),
    ],
    { sha256: "1".repeat(64), sizeBytes: 2048 },
  ),
  document("notes/=1+1 | <b>.txt", ["Checked."], { sha256: "2".repeat(64), sizeBytes: 8 }),
);

const outputs = async () => {
  const run = unwrap(await runTask([evidenceRegister], INPUT));
  return [...run.rules, run.engineRecord];
};

describe("views", () => {
  test("the Markdown view matches its golden file", async () => {
    const markdown = toMarkdown(await outputs());
    if (process.env.UPDATE_GOLDEN === "1") await Bun.write(GOLDEN, markdown);
    expect(markdown).toBe(await Bun.file(GOLDEN).text());
  });

  test("the XLSX view has a findings sheet, then each output headed by its engine", async () => {
    const book = await readXlsx(unwrap(await toXlsx(await outputs())));
    const [findings, register, engines] = book.sheets;
    expect(book.sheets.map((sheet) => sheet.name)).toEqual([
      "Findings",
      "FR-40 Evidence register",
      "FR-50 Engine record",
    ]);
    expect(findings?.rows[0]).toEqual(["Rule", "Kind", "Subject", "Files", "Quotes", "Detail"]);
    expect(findings?.rows[1]?.slice(0, 3)).toEqual([
      "FR-40",
      "draft",
      "policies/backup-policy.docx",
    ]);
    expect(register?.rows[0]?.slice(0, 2)).toEqual(["Produced by", "rules FR-40 v1"]);
    // Text that looks like a formula is written, and read back, as text.
    expect(register?.rows[3]?.[0]).toBe("notes/=1+1 | <b>.txt");
    expect(engines?.rows[0]?.slice(0, 2)).toEqual(["Produced by", "rules FR-50 v1"]);
    expect(engines?.rows[3]?.slice(0, 3)).toEqual([
      "FR-40 Evidence register",
      "rules",
      "rules FR-40 v1",
    ]);
  });

  test("a rule title with characters Excel forbids in a sheet name still makes a workbook", async () => {
    const rule = defineRule({
      id: "FR-43",
      version: 1,
      title: "Coverage/rescinded: [checks]?",
      kinds: [],
      columns: [],
      evaluate: () => ok({ rows: [], findings: [] }),
    });
    const output = unwrap(await rule.run(inputOf()));
    const book = await readXlsx(unwrap(await toXlsx([output])));
    expect(book.sheets.map((sheet) => sheet.name)).toEqual([
      "Findings",
      "FR-43 Coverage-rescinded- -chec",
    ]);
  });

  test("sheet names that clash ignoring case, or end in an apostrophe, still make a workbook", async () => {
    const rule = (title: string) =>
      defineRule({
        id: "FR-41",
        version: 1,
        title,
        kinds: [],
        columns: [],
        evaluate: () => ok({ rows: [], findings: [] }),
      });
    const outputs = await Promise.all(
      ["Document set", "DOCUMENT SET", "Document set", "Checks of the 'set'"].map(async (title) =>
        unwrap(await rule(title).run(inputOf())),
      ),
    );
    const book = await readXlsx(unwrap(await toXlsx(outputs)));
    expect(book.sheets.map((sheet) => sheet.name)).toEqual([
      "Findings",
      "FR-41 Document set",
      "FR-41 DOCUMENT SET (2)",
      "FR-41 Document set (3)",
      "FR-41 Checks of the 'set",
    ]);
  });

  test.each(["Correct-Horse", "Good/Night"])(
    "the password %s is masked in a view",
    async (word) => {
      const note = document("tickets/inc-2.txt", [
        `Account svc-backup password: ${word} until reset.`,
      ]);
      const { rules } = unwrap(await runTask([redactionCheck], inputOf(note)));
      expect(rules[0]?.findings[0]?.quotes[0]?.quote).toContain(word);
      expect(toMarkdown(rules)).not.toContain(word);
    },
  );

  test("a redaction finding's secret is masked in both views; its label and file stay", async () => {
    const ticket = document("tickets/inc-1.txt", [
      "Service account svc-backup password: Hunter2!x reset on request.",
    ]);
    const run = unwrap(await runTask([redactionCheck], inputOf(ticket)));
    expect(run.rules[0]?.findings[0]?.quotes[0]?.quote).toContain("Hunter2!x");
    const markdown = toMarkdown(run.rules);
    expect(markdown).not.toContain("Hunter2");
    expect(markdown).toContain("password: \\[redacted\\]");
    const book = await readXlsx(unwrap(await toXlsx(run.rules)));
    const text = JSON.stringify(book.sheets.map((sheet) => sheet.rows));
    expect(text).not.toContain("Hunter2");
    expect(text).toContain("tickets/inc-1.txt");
  });
});

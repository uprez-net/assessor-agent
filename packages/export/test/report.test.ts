import { describe, expect, test } from "bun:test";
import { join } from "node:path";
import { unwrap } from "@aa/audit/testing";
import { type DocumentsReviewedRow, ScopeMarkId } from "@aa/core";
import fc from "fast-check";
import { unzipSync } from "fflate";
import {
  type DecidedControls,
  DRAFT_NOTE,
  loadDecidedControls,
  reportDocx,
  reportDraft,
  reportMarkdown,
} from "#src/index.ts";
import { CANARY, decidedEngagement, EXPORTED_AT, source } from "./matrix-support.ts";

/**
 * The synthetic engagement's report draft in Markdown, its engagement id written `<engagement>`.
 * After a deliberate change, regenerate it (`AA_UPDATE_GOLDEN=1 bun test report`) and review
 * the diff.
 */
const GOLDEN = join(import.meta.dir, "golden", "report-draft.md");

const APPENDIX: DocumentsReviewedRow[] = [
  {
    path: `policies/${CANARY}-patching.pdf`,
    title: "Synthetic Patching Policy",
    kind: "policy",
    documentId: "POL-007",
    version: "3.1",
    approved: "2026-11-02",
    label: "OS",
    sha256: "a".repeat(64),
    readable: true,
  },
  { path: "exports/firewall.xlsx", label: "P", sha256: "b".repeat(64), readable: true },
];

/** The synthetic engagement's decided controls, with one control marked out of scope. */
async function decided(): Promise<DecidedControls> {
  const engagement = await decidedEngagement();
  const loaded = unwrap(await loadDecidedControls(engagement.store, source));
  unwrap(await engagement.store.close());
  const mark = {
    id: ScopeMarkId.generate(),
    ismId: "ISM-9008",
    inScope: false,
    reason: "Synthetic: no wireless network | in the boundary.",
  };
  return { ...loaded, outOfScope: [mark] };
}

const draftOf = (rows: DecidedControls, documentsReviewed = APPENDIX) =>
  reportDraft({ decided: rows, documentsReviewed, at: EXPORTED_AT });

/** The parts of a DOCX, by path, as text. */
const partsOf = (bytes: Uint8Array): Record<string, string> =>
  Object.fromEntries(
    Object.entries(unzipSync(bytes)).map(([path, part]) => [path, new TextDecoder().decode(part)]),
  );

/** Any text, and text made of what breaks Markdown tables and XML. */
const TEXT = fc.oneof(
  fc.string({ unit: "binary", maxLength: 80 }),
  fc.string({ unit: fc.constantFrom("\u0000", "\ud800", "\\", "|", "\n", "<", "&", "a") }),
);

describe("the report draft (P6-T2, FR-33, FR-49, principle P4)", () => {
  test("the Markdown reads as the golden draft", async () => {
    const rows = await decided();
    const markdown = reportMarkdown(draftOf(rows)).replaceAll(rows.engagementId, "<engagement>");
    if (process.env.AA_UPDATE_GOLDEN === "1") await Bun.write(GOLDEN, markdown);
    expect(markdown).toBe(await Bun.file(GOLDEN).text());
  });

  test("6.1 states the assessment's one degree, or asks the assessor for it (#225)", async () => {
    const rows = await decided();
    const methodology = (markdown: string) =>
      markdown.slice(markdown.indexOf("## 6.1"), markdown.indexOf("## 6.2"));
    const given = reportMarkdown(
      reportDraft({
        decided: { ...rows, undecided: [] },
        documentsReviewed: APPENDIX,
        at: EXPORTED_AT,
        degree: "Focused",
      }),
    );
    expect(methodology(given)).toContain(
      "The assessment was carried out to the Focused degree of the IRAP Common Assessment Framework, for every control in scope.",
    );
    expect(methodology(reportMarkdown(draftOf(rows)))).toContain(
      "state the assessment's degree (Basic, Focused or Comprehensive)",
    );
  });

  test("6.1 claims the degree only for the decided controls of a partial draft (#225)", async () => {
    const rows = await decided();
    expect(rows.undecided.length).toBeGreaterThan(0);
    const markdown = reportMarkdown(
      reportDraft({ decided: rows, documentsReviewed: APPENDIX, at: EXPORTED_AT, degree: "Basic" }),
    );
    const methodology = markdown.slice(markdown.indexOf("## 6.1"), markdown.indexOf("## 6.2"));
    expect(methodology).toContain(
      "The assessment was carried out to the Basic degree of the IRAP Common Assessment Framework, for the controls in scope that were decided; section 6.3 Limitations lists those not covered.",
    );
    expect(methodology).not.toContain("every control in scope");
    for (const id of rows.undecided) expect(markdown).toContain(id);
  });

  test("has the ASD template's sections in its order, each marked as a draft (#173)", async () => {
    const draft = draftOf(await decided());
    expect(draft.sections.map((section) => section.title)).toEqual([
      "Front matter: document details",
      "3 Executive summary",
      "3.1 and 7.1 Strengths",
      "3.1 and 7.1 Weaknesses",
      "6.1 Assessment methodology",
      "6.2 Sampling and evidence collection",
      "6.3 Assessment boundary and exclusions",
      "6.3 Limitations",
      "7.8 Control overview",
      "8.1 Assessment of ISM guidelines",
    ]);
    for (const section of draft.sections) {
      expect(section.blocks[0]).toEqual({ kind: "note", text: DRAFT_NOTE });
    }
    expect(draft.notice).toStartWith("DRAFT");
  });

  test("7.8 puts a business decision, an alternate control and a missing remediation in place", async () => {
    const rows = await decided();
    const [first, second, third] = rows.rows;
    const details = second?.details;
    if (first === undefined || second === undefined || third === undefined || !details) {
      throw new Error("rows");
    }
    const business = { ...details, businessDecision: "Synthetic: the legacy app needs it." };
    const alternate = {
      ...first,
      outcome: { ...first.outcome, outcome: "Alternate control" as const },
    };
    const changed = [alternate, { ...second, details: business }, { ...third, details: undefined }];
    const markdown = reportMarkdown(draftOf({ ...rows, rows: changed }));
    const overview = markdown.slice(markdown.indexOf("## 7.8"), markdown.indexOf("## 8.1"));
    expect(overview).toContain(
      "| ISM-9001 | Synthetic control: a synthetic security officer is appointed. | Canaryp6t1matrix: MFA on every remote login, enforced by the identity provider. |",
    );
    expect(overview).toContain("Synthetic: the legacy app needs it. |");
    expect(overview).toContain("### Controls requiring remediation\n\nNone.");
    expect(overview).toContain(
      "_For the assessor: 1 control has no recommended remediation yet; press d on the review screen to record it._",
    );
  });

  test("holds no unreviewed content: no proposal's outcome or justification", async () => {
    const markdown = reportMarkdown(draftOf(await decided()));
    expect(markdown).toContain("the model's justification for ISM-9001");
    for (const ismId of ["ISM-9002", "ISM-9003", "ISM-9007"]) {
      expect(markdown).not.toContain(`the model's justification for ${ismId}`);
    }
    expect(markdown).not.toContain("| ISM-9003 |");
    expect(markdown).toContain("1 control in scope (ISM-9003).");
    expect(markdown).not.toContain("First thought");
  });

  test("is marked at the highest classification of its inputs (SR-12)", async () => {
    const rows = await decided();
    expect(draftOf(rows).marking).toBe("PROTECTED");
    expect(draftOf({ ...rows, label: "OS" }, []).marking).toBe("OFFICIAL: Sensitive");
  });

  test("the DOCX holds the same text, the marking in its header and footer", async () => {
    const draft = draftOf(await decided());
    const parts = partsOf(unwrap(await reportDocx(draft)));
    const body = parts["word/document.xml"] ?? "";
    expect(body).toContain("IRAP assessment report: draft sections");
    expect(body).toContain("3 Executive summary");
    expect(body).toContain("8.1 Assessment of ISM guidelines");
    expect(body).toContain("Controls requiring remediation");
    expect(body).toContain("Synthetic Patching Policy");
    expect(body).toContain("<w:tblHeader/>");
    expect(body).not.toContain("the model&apos;s justification for ISM-9007");
    const header = Object.entries(parts).find(([path]) => path.startsWith("word/header"));
    const footer = Object.entries(parts).find(([path]) => path.startsWith("word/footer"));
    expect(header?.[1]).toContain("PROTECTED");
    expect(footer?.[1]).toContain("PROTECTED");
  });

  test("any justification keeps the Markdown's tables whole and the DOCX valid XML", async () => {
    const rows = await decided();
    const invalidXml = /(?![\t\n\r])\p{Cc}|\p{Cs}|[\uFFFE\uFFFF]/u;
    await fc.assert(
      fc.asyncProperty(TEXT, async (justification) => {
        const odd = { ...rows, rows: rows.rows.map((row) => ({ ...row, justification })) };
        const draft = draftOf(odd);
        const cells = (line: string) => line.split(/(?<!\\)\|/).length;
        const tables = reportMarkdown(draft)
          .split("\n\n")
          .filter((block) => block.startsWith("| "));
        for (const lines of tables.map((block) => block.split("\n"))) {
          for (const line of lines) expect(cells(line)).toBe(cells(lines[0] ?? ""));
        }
        const body = partsOf(unwrap(await reportDocx(draft)))["word/document.xml"] ?? "";
        expect(invalidXml.test(body)).toBe(false);
      }),
      { numRuns: 25 },
    );
  });
});

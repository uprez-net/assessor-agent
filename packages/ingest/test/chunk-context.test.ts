import { describe, expect, test } from "bun:test";
import { MAX_CHUNK_CONTEXT_CHARS } from "@aa/core";
import { contextHeader, placed } from "#src/chunk-context.ts";
import { chunkSegments } from "#src/index.ts";

/** Context headers (#272): built by code from the file, its parser's label and its headings. */
describe("placed", () => {
  test("a label holds until the next one; headings give the section path", () => {
    const places = placed([
      { text: "# Policy", label: 'PDF "Patching"' },
      { text: "Intro." },
      { text: "## Scope" },
      { text: "### Servers" },
      { text: "## Exceptions", label: "Other" },
      { text: "Body." },
    ]).map((segment) => segment.place);
    expect(places).toEqual([
      { label: 'PDF "Patching"', section: "Policy" },
      { label: 'PDF "Patching"', section: "Policy" },
      { label: 'PDF "Patching"', section: "Policy > Scope" },
      { label: 'PDF "Patching"', section: "Policy > Scope > Servers" },
      { label: "Other", section: "Policy > Exceptions" },
      { label: "Other", section: "Policy > Exceptions" },
    ]);
  });

  test("a heading that skips a level leaves no empty step in the path", () => {
    const [, deep] = placed([{ text: "# A" }, { text: "### C" }]);
    expect(deep?.place.section).toBe("A > C");
  });
});

describe("contextHeader", () => {
  test("joins the file and entry path, the label and the section; empty when there is none", () => {
    expect(contextHeader("mail/a.eml", ["b.zip", "c.docx"], { label: "L", section: "S" })).toBe(
      "File: mail/a.eml > b.zip > c.docx | L | Section: S",
    );
    expect(contextHeader(undefined, undefined, {})).toBe("");
  });

  test("is clipped to the stored limit", () => {
    const header = contextHeader("a.txt", undefined, { label: "x".repeat(2000) });
    expect(header).toHaveLength(MAX_CHUNK_CONTEXT_CHARS);
    expect(header.endsWith("…")).toBe(true);
  });

  test("chunks carry the header of their first segment, and the text never holds it", () => {
    const [chunk] = chunkSegments(
      [
        { text: "Sheet Risks", label: "Sheet Risks · columns: Owner | Status" },
        { text: "Ann\tDone" },
      ],
      undefined,
      "risk.xlsx",
    );
    expect(chunk?.context).toBe("File: risk.xlsx | Sheet Risks · columns: Owner | Status");
    expect(chunk?.text).not.toContain("File:");
  });
});

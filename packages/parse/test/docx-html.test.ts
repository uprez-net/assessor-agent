import { describe, expect, test } from "bun:test";
import { docxHtmlSegments } from "#src/docx-html.ts";

/** DOCX through mammoth's HTML (#271, audit I8): headings and tables kept. */
describe("docxHtmlSegments", () => {
  test("headings become # lines the chunker follows; paragraphs and list items their text", () => {
    const html =
      "<h1>Backup policy</h1><p>Backups run &amp; are tested.</p><h2>Frequency</h2><ul><li>Daily</li><li>Weekly&nbsp;full</li></ul>";
    expect(docxHtmlSegments(html)).toEqual([
      { text: "# Backup policy", lineStart: 1, lineEnd: 1 },
      { text: "Backups run & are tested.", lineStart: 2, lineEnd: 2 },
      { text: "## Frequency", lineStart: 3, lineEnd: 3 },
      { text: "Daily", lineStart: 4, lineEnd: 4 },
      { text: "Weekly full", lineStart: 5, lineEnd: 5 },
    ]);
  });

  test("a table is read a row at a time, every row after the first with its header cells", () => {
    const html =
      "<table><tr><td><p>Asset</p></td><td><p>Owner</p></td></tr><tr><td><p>Portal</p></td><td><p>Ann</p><p>Lee</p></td></tr><tr><td><p></p></td><td><p>Ben</p></td></tr></table><p>After.</p>";
    expect(docxHtmlSegments(html)).toEqual([
      { text: "Asset | Owner", lineStart: 1, lineEnd: 2 },
      { text: "Asset: Portal | Owner: Ann Lee", lineStart: 3, lineEnd: 5 },
      { text: " | Owner: Ben", lineStart: 6, lineEnd: 7 },
      { text: "After.", lineStart: 8, lineEnd: 8 },
    ]);
  });

  test("a nested list item keeps its parent item's text, which comes first", () => {
    const html = "<ul><li>Patch servers<ul><li>Within seven days</li></ul></li><li>Next</li></ul>";
    expect(docxHtmlSegments(html)).toEqual([
      { text: "Patch servers", lineStart: 1, lineEnd: 1 },
      { text: "Within seven days", lineStart: 2, lineEnd: 2 },
      { text: "Next", lineStart: 3, lineEnd: 3 },
    ]);
  });

  test("merged cells are placed in the columns they cover before the header names are given", () => {
    const html =
      "<table><tr><td><p>System</p></td><td><p>Owner</p></td><td><p>Tier</p></td></tr>" +
      '<tr><td rowspan="2"><p>A</p></td><td><p>Alice</p></td><td><p>1</p></td></tr>' +
      "<tr><td><p>Bob</p></td><td><p>2</p></td></tr>" +
      '<tr><td colspan="2"><p>Shared</p></td><td><p>3</p></td></tr></table>';
    expect(docxHtmlSegments(html).map((segment) => segment.text)).toEqual([
      "System | Owner | Tier",
      "System: A | Owner: Alice | Tier: 1",
      "Owner: Bob | Tier: 2",
      "System: Shared | Tier: 3",
    ]);
  });

  test("a row span past 64 rows still covers its column; a column span is cut at 64", () => {
    const below = Array.from({ length: 65 }, (_, i) => `<tr><td><p>Owner ${i + 1}</p></td></tr>`);
    const html =
      "<table><tr><td><p>System</p></td><td><p>Owner</p></td></tr>" +
      `<tr><td rowspan="66"><p>A</p></td><td><p>Owner 0</p></td></tr>${below.join("")}</table>`;
    const texts = docxHtmlSegments(html).map((segment) => segment.text);
    expect(texts.at(-1)).toBe("Owner: Owner 65");
    const wide = '<table><tr><td colspan="9999"><p>All</p></td><td><p>Next</p></td></tr></table>';
    expect(docxHtmlSegments(wide).map((segment) => segment.text)).toEqual(["All | Next"]);
  });

  test("a table inside a cell is read as that cell's text; empty paragraphs still count", () => {
    const html =
      "<p></p><table><tr><td><p>Outer</p></td></tr><tr><td><table><tr><td><p>inner a</p></td><td><p>inner b</p></td></tr></table></td></tr></table>";
    expect(docxHtmlSegments(html)).toEqual([
      { text: "Outer", lineStart: 2, lineEnd: 2 },
      { text: "Outer: inner a inner b", lineStart: 3, lineEnd: 4 },
    ]);
  });
});

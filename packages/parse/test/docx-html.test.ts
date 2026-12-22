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

  test("a table inside a cell is read as that cell's text; empty paragraphs still count", () => {
    const html =
      "<p></p><table><tr><td><p>Outer</p></td></tr><tr><td><table><tr><td><p>inner a</p></td><td><p>inner b</p></td></tr></table></td></tr></table>";
    expect(docxHtmlSegments(html)).toEqual([
      { text: "Outer", lineStart: 2, lineEnd: 2 },
      { text: "Outer: inner a inner b", lineStart: 3, lineEnd: 4 },
    ]);
  });
});

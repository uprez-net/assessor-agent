import { describe, expect, test } from "bun:test";
import { EvidenceFileId, type EvidenceLibraryItem } from "@aa/core";
import fc from "fast-check";
import { renderToStaticMarkup } from "react-dom/server";
import { dayOf, sizeText } from "#src/kit/format.ts";
import { queued } from "#src/screens/evidence/IngestPanel.tsx";
import { Library } from "#src/screens/evidence/Library.tsx";
import { addedIds, flaggedPieces, lookReason } from "#src/screens/evidence/library.ts";

const item = (n: number, extra: Partial<EvidenceLibraryItem> = {}): EvidenceLibraryItem => ({
  id: EvidenceFileId.parse(`01a296a5-65be-77f4-8108-b822e0599c${String(n).padStart(2, "0")}`),
  name: `synthetic/policy-${n}.md`,
  mediaType: "text/markdown",
  sizeBytes: 2048,
  label: "OS",
  ingestedAt: "2026-12-21T01:00:00Z",
  parseStatus: "parsed",
  chunks: 3,
  ...extra,
});

describe("the evidence library", () => {
  test("the items an ingest added are those the list did not have", () => {
    expect([...addedIds([item(1)], [item(1), item(2)])]).toEqual([item(2).id]);
  });
  test("files that need a look say why", () => {
    expect(lookReason(item(1, { parseStatus: "failed", parseFailure: "encrypted PDF" }))).toBe(
      "Parse failed: encrypted PDF",
    );
    expect(lookReason(item(1, { parseStatus: "needs_ocr" }))).toContain("OCR");
    expect(lookReason(item(1, { chunks: 0 }))).toBe("No text found");
    expect(lookReason(item(1))).toBeUndefined();
  });
  test("flagged pieces put back together are the chunk's text, whatever the flags", () => {
    fc.assert(
      fc.property(fc.string(), fc.array(fc.tuple(fc.nat(60), fc.nat(60))), (text, spans) => {
        const flags = spans
          .filter(([a, b]) => a !== b)
          .map(([a, b]) => ({
            cue: "role-marker" as const,
            span: { start: Math.min(a, b), end: Math.max(a, b) },
          }));
        expect(
          flaggedPieces(text, flags)
            .map((p) => p.text)
            .join(""),
        ).toBe(text);
      }),
    );
  });
  test("the library table marks new items in words and lists every column", () => {
    const html = renderToStaticMarkup(
      <Library items={[item(1), item(2)]} added={new Set([item(2).id])} onOpen={() => undefined} />,
    );
    expect(html).toContain("synthetic/policy-2.md");
    expect(html).toContain("New: ");
    for (const label of ["Name", "Type", "Size", "Label", "Supplied by", "Ingested"])
      expect(html).toContain(`>${label}<`);
  });
  test("paths dropped twice are queued once; sizes and days read plainly", () => {
    expect(queued(["/a", "/b"], ["/b", "/c"])).toEqual(["/a", "/b", "/c"]);
    expect(sizeText(512)).toBe("512 bytes");
    expect(sizeText(1536)).toBe("1.5 KB");
    expect(dayOf("2026-12-21T01:00:00Z")).toBe("2026-12-21");
  });
});

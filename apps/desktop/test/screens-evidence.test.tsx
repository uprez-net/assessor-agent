import { describe, expect, test } from "bun:test";
import {
  EVIDENCE_PATH_MAX,
  EVIDENCE_PATHS_MAX,
  EvidenceFileId,
  type EvidenceLibraryItem,
} from "@aa/core";
import fc from "fast-check";
import { renderToStaticMarkup } from "react-dom/server";
import { dayOf, sizeText } from "#src/kit/format.ts";
import { summaryOf, wasAdded } from "#src/screens/evidence/IngestPanel.tsx";
import { Library } from "#src/screens/evidence/Library.tsx";
import { addedIds, flaggedPieces, lookReason, typeWords } from "#src/screens/evidence/library.ts";
import {
  checkBatches,
  KIND_LOOK,
  parsePaths,
  pathOfLine,
  queued,
  sendable,
  unchecked,
  withChecks,
  withKind,
  withTooLong,
} from "#src/screens/evidence/paths.ts";
import type { Ran } from "#src/state/controller.ts";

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
  test("a file's type is in words, and a type with none keeps its media type (#287)", () => {
    expect(typeWords("application/pdf")).toBe("PDF");
    expect(typeWords("application/x-other")).toBe("application/x-other");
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
    expect(queued([{ path: "/a" }, { path: "/b", kind: "file" }], ["/b", "/c", "/c"])).toEqual([
      { path: "/a" },
      { path: "/b", kind: "file" },
      { path: "/c" },
    ]);
    expect(sizeText(512)).toBe("512 bytes");
    expect(sizeText(1536)).toBe("1.5 KB");
    expect(dayOf("2026-12-21T01:00:00Z")).toBe("2026-12-21");
  });
});

describe("evidence by typed or pasted path (#257)", () => {
  test("one path", () => {
    expect(parsePaths("/home/me/evidence")).toEqual(["/home/me/evidence"]);
  });
  test("several paths, one per line, with Windows and POSIX line ends; blank lines dropped", () => {
    expect(parsePaths("/a/one.pdf\r\n\r\nC:\\Evidence\\two.zip\n  /b/three  \n")).toEqual([
      "/a/one.pdf",
      "C:\\Evidence\\two.zip",
      "/b/three",
    ]);
  });
  test("quotes a file manager adds are removed, double or single", () => {
    expect(pathOfLine('"C:\\Client Files\\Policies"')).toBe("C:\\Client Files\\Policies");
    expect(pathOfLine("'/home/me/My Evidence/upload.zip'")).toBe("/home/me/My Evidence/upload.zip");
    expect(pathOfLine('"half quoted')).toBe('"half quoted');
  });
  test("spaces inside the quotes are part of the path and kept", () => {
    expect(pathOfLine('  "/tmp/policy "  ')).toBe("/tmp/policy ");
    expect(pathOfLine("' /tmp/lead'")).toBe(" /tmp/lead");
  });
  test("spaces inside a path are kept, never split on", () => {
    expect(parsePaths("/Users/me/Client Docs/IT Security Policy.docx")).toEqual([
      "/Users/me/Client Docs/IT Security Policy.docx",
    ]);
    expect(parsePaths("C:\\Program Files\\x y\\z.pdf")).toEqual(["C:\\Program Files\\x y\\z.pdf"]);
  });
  test("a path typed twice, or pasted with a duplicate, is queued once", () => {
    expect(parsePaths("/a\n/a\n'/a'")).toEqual(["/a"]);
    expect(queued(queued([], parsePaths("/a\n/b")), parsePaths("/b\n/c"))).toHaveLength(3);
  });
  test("the sidecar's checks are filled in; a missing path is flagged and never sent", () => {
    const queue = withChecks(queued([], ["/f", "/z.zip", "/d", "/gone", "/locked", "/new"]), [
      { path: "/f", kind: "file" },
      { path: "/z.zip", kind: "zip" },
      { path: "/d", kind: "folder" },
      { path: "/gone", kind: "missing" },
      { path: "/locked", kind: "unreadable" },
    ]);
    expect(unchecked(queue)).toEqual(["/new"]);
    expect(sendable(queue)).toEqual(["/f", "/z.zip", "/d"]);
    expect(KIND_LOOK.zip.words).toBe("ZIP archive");
    expect(KIND_LOOK.folder.words).toBe("Folder");
    expect(KIND_LOOK.missing.words).toContain("not be added");
  });
  test("a path too long for the sidecar is marked and never holds back the others", () => {
    const long = `/${"a".repeat(EVIDENCE_PATH_MAX)}`;
    const queue = withTooLong(queued([], ["/ok", long]));
    expect(queue.find((item) => item.path === long)?.kind).toBe("too-long");
    expect(unchecked(queue)).toEqual(["/ok"]);
    expect(checkBatches(["/ok", long])).toEqual([["/ok"]]);
    expect(sendable(queue)).toEqual([]);
  });
  test("checks are asked in batches the sidecar takes", () => {
    const paths = Array.from({ length: EVIDENCE_PATHS_MAX + 1 }, (_, n) => `/p${n}`);
    const batches = checkBatches(paths);
    expect(batches.map((batch) => batch.length)).toEqual([EVIDENCE_PATHS_MAX, 1]);
    expect(batches.flat()).toEqual(paths);
  });
  test("a path whose check failed or went unanswered stops showing Checking and is not sent", () => {
    const checked = withChecks(queued([], ["/f", "/lost"]), [{ path: "/f", kind: "file" }]);
    const queue = withKind(checked, ["/f", "/lost"], "unchecked");
    expect(queue).toEqual([
      { path: "/f", kind: "file" },
      { path: "/lost", kind: "unchecked" },
    ]);
    expect(unchecked(queue)).toEqual([]);
    expect(sendable(queue)).toEqual(["/f"]);
    expect(KIND_LOOK.unchecked.words).toContain("Could not be checked");
  });
  const run = (more: { failed?: boolean; complete?: boolean } = {}): Ran => {
    const data = { complete: more.complete ?? true };
    const events = [{ event: "result", actionId: "ingest", title: "Ingest", data }];
    return { failed: more.failed ?? false, reply: { events, errors: [] } } as never;
  };
  test("the summary says how many paths were added", () => {
    expect(summaryOf({ asked: 2, runs: [run(), run()] })).toBe("Added 2 of 2 paths.");
    expect(summaryOf({ asked: 3, runs: [run(), run({ failed: true })] })).toBe(
      "Added 1 of 3 paths. One could not be added: its error is below. 1 not started after it.",
    );
  });
  test("an ingest that was stopped before its last file is not counted as added", () => {
    expect(wasAdded(run({ complete: false }))).toBe(false);
    expect(summaryOf({ asked: 2, runs: [run(), run({ complete: false })] })).toBe(
      "Added 1 of 2 paths. One was stopped before its last file: add it again for the rest.",
    );
  });
});

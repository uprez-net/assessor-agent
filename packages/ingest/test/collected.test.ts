import { describe, expect, test } from "bun:test";
import { unwrap, verified } from "@aa/audit/testing";
import {
  type AaErrorCode,
  aaError,
  err,
  type IngestFailure,
  type MediaType,
  ok,
  REDACTED,
} from "@aa/core";
import { sha256Of } from "@aa/crypto";
import { type CollectedDocument, type EvidenceParser, ingestCollected } from "#src/index.ts";
import {
  chunksOf,
  copyOf,
  type IngestEngagement,
  ingestEngagement,
  recording,
  storedFiles,
  textParser,
} from "./support/engagement.ts";

/** Synthetic: no real key (guardrail 10). */
const SECRET = `ghp_${"P".repeat(36)}`;
const encode = (text: string) => new TextEncoder().encode(text);
/** Bytes that are not UTF-8, so the document cannot be masked in place. */
const binary = (text: string) => new Uint8Array([0xff, 0xfe, 0x0a, ...encode(text)]);

const document = (path: string, bytes: Uint8Array): CollectedDocument => ({
  path,
  read: () => Promise.resolve(ok(bytes)),
});
const refused = (path: string, code: AaErrorCode): CollectedDocument => ({
  path,
  read: () => Promise.resolve(err(aaError(code, "synthetic"))),
});
const leftOut = (path: string, reason: IngestFailure): CollectedDocument => ({
  path,
  read: () => Promise.resolve(ok({ leftOut: reason })),
});
const collect = async (
  engagement: IngestEngagement,
  documents: readonly CollectedDocument[],
  parse: EvidenceParser = textParser().parse,
) =>
  unwrap(await ingestCollected({ store: engagement.store, log: engagement.log, documents, parse }));

describe("ingestCollected", () => {
  test("stores a document from memory as ingest does, and audits it", async () => {
    const { engagement, events } = recording(await ingestEngagement());
    const bytes = encode("# Synthetic runbook\nRestore from backup\n");
    const { report, masked } = await collect(engagement, [document("github.com/o/r/a.md", bytes)]);
    expect(report).toMatchObject({ complete: true, found: 1, stored: 1, problems: [] });
    expect(masked).toBe(0);
    const file = (await storedFiles(engagement)).get("github.com/o/r/a.md");
    if (file === undefined) throw new Error("not stored");
    expect(file.sha256).toBe(sha256Of(bytes).toHex());
    expect(await copyOf(engagement, file)).toEqual(Buffer.from(bytes));
    expect(events.map(({ event }) => event.action)).toEqual(["evidence.ingested"]);
    expect((await verified(engagement)).status).toBe("intact");
  });

  test("masks a secret in text before it is stored, hashed or parsed", async () => {
    const engagement = await ingestEngagement();
    const { parse, calls } = textParser();
    const text = `token ${SECRET}\npassword = PLANTED-1\n`;
    const { report, masked } = await collect(engagement, [document("a.md", encode(text))], parse);
    expect(report.stored).toBe(1);
    expect(masked).toBe(2);
    const kept = `token ${REDACTED}\npassword = ${REDACTED}\n`;
    expect(calls).toEqual([kept]);
    const file = (await storedFiles(engagement)).get("a.md");
    if (file === undefined) throw new Error("not stored");
    expect((await copyOf(engagement, file)).toString()).toBe(kept);
    expect(file.sha256).toBe(sha256Of(encode(kept)).toHex());
    expect(JSON.stringify(await chunksOf(engagement, file))).not.toContain(SECRET);
  });

  test("leaves out a document that is not text and holds a secret, and stores a clean one", async () => {
    const engagement = await ingestEngagement();
    const written: string[] = [];
    const writeEvidence: typeof engagement.store.writeEvidence = (id, source) => {
      written.push(id);
      return engagement.store.writeEvidence(id, source);
    };
    const store = new Proxy(engagement.store, {
      get: (target, key) => (key === "writeEvidence" ? writeEvidence : Reflect.get(target, key)),
    });
    const { report } = await collect({ ...engagement, store }, [
      document("with.docx", binary(`key ${SECRET}`)),
      document("clean.docx", binary("nothing here")),
    ]);
    expect(report.problems).toEqual([
      { path: "with.docx", status: "not_stored", reason: "holds_secret" },
    ]);
    expect(report.stored).toBe(1);
    expect(written).toHaveLength(1);
  });

  test("a secret in an entry of an archive leaves the archive out", async () => {
    const engagement = await ingestEngagement();
    const base = textParser().parse;
    const segments = [{ text: `key ${SECRET}` }];
    const entry = { path: "in.txt", mediaType: "text/plain", sizeBytes: 9, status: "parsed" };
    const parse = Object.assign(
      () =>
        Promise.resolve(
          ok({ mediaType: "application/zip", segments: [], entries: [{ ...entry, segments }] }),
        ),
      { maxInputBytes: base.maxInputBytes },
    ) as unknown as EvidenceParser;
    const { report } = await collect(engagement, [document("a.zip", binary("x"))], parse);
    expect(report.problems[0]?.reason).toBe("holds_secret");
  });

  test("a document its source leaves out is named, and the rest go on", async () => {
    const engagement = await ingestEngagement();
    const { report } = await collect(engagement, [
      leftOut("gone.md", "unreadable"),
      leftOut("large.pdf", "in_git_lfs"),
      leftOut("huge.md", "input_too_large"),
      document("a.md", encode("text")),
    ]);
    expect(report.complete).toBe(true);
    expect(report.stored).toBe(1);
    expect(report.problems.map(({ reason }) => reason)).toEqual([
      "unreadable",
      "in_git_lfs",
      "input_too_large",
    ]);
  });

  test("a document that is not text is stored only if all of it could be checked", async () => {
    const engagement = await ingestEngagement();
    const parser = textParser();
    const bad = (text: string) => new Uint8Array([...encode(text), 0xff]);
    const { report } = await collect(
      engagement,
      [
        document("legacy.md", bad(`FAIL:parse_failed password = Plant3d!x`)),
        document("scan.png", bad("OCR")),
        document("empty.bin", new Uint8Array([0xff])),
      ],
      Object.assign(
        async (input: Parameters<EvidenceParser>[0]) => {
          if (input.bytes.length === 1)
            return ok({ mediaType: "application/octet-stream" as const, segments: [] });
          return parser.parse(input);
        },
        { maxInputBytes: parser.parse.maxInputBytes },
      ),
    );
    expect(report.stored).toBe(0);
    expect(report.problems.map(({ reason }) => reason)).toEqual([
      "parse_failed",
      "not_checked",
      "not_checked",
    ]);
    expect((await storedFiles(engagement)).size).toBe(0);
  });

  test.each<MediaType>(["application/pdf", "message/rfc822"])(
    "%s made only of ASCII is checked by its decoded text",
    async (mediaType) => {
      const engagement = await ingestEngagement();
      const { maxInputBytes } = textParser().parse;
      const parse = Object.assign(
        async ({ bytes }: Parameters<EvidenceParser>[0]) => {
          const text = atob(new TextDecoder().decode(bytes).split(" ")[0] ?? "");
          return ok({ mediaType, segments: [{ text, lineStart: 1, lineEnd: 1 }] });
        },
        { maxInputBytes },
      );
      const { report, masked } = await collect(
        engagement,
        [
          document("hidden", encode(btoa("password: Plant3d!x"))),
          document("in-clear", encode(`${btoa("a title")} password: Plant3d!x`)),
          document("clean", encode(btoa("nothing here"))),
        ],
        parse,
      );
      expect(report.problems.map(({ path, reason }) => [path, reason])).toEqual([
        ["hidden", "holds_secret"],
        ["in-clear", "holds_secret"],
      ]);
      expect([...(await storedFiles(engagement)).keys()]).toEqual(["clean"]);
      expect(masked).toBe(0);
    },
  );

  test("a provider that fails ends the run early and keeps what is done", async () => {
    const engagement = await ingestEngagement();
    const { report } = await collect(engagement, [
      document("a.md", encode("one")),
      refused("b.md", "INTERNAL_CONNECTOR_FAILED"),
      document("c.md", encode("three")),
    ]);
    expect(report).toMatchObject({ complete: false, stored: 1 });
    expect([...(await storedFiles(engagement)).keys()]).toEqual(["a.md"]);
  });

  test("the same document again is unchanged, masked ones included", async () => {
    const engagement = await ingestEngagement();
    const documents = [document("a.md", encode(`token ${SECRET}`))];
    await collect(engagement, documents);
    const again = await collect(engagement, documents);
    expect(again.report).toMatchObject({ stored: 0, unchanged: 1 });
    expect(again.masked).toBe(0);
  });
});

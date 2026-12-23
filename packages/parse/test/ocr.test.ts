import { afterAll, beforeAll, describe, expect, test } from "bun:test";
import { ParseOutput } from "@aa/core";
import { firstImport } from "@aa/core/testing";
import { MEDIA } from "#src/media-types.ts";
import { type OcrEngine, paragraphsOf } from "#src/ocr/engine.ts";
import { ocrSegments } from "#src/ocr/image-parser.ts";
import { OCR_ADAPTER_REFUSAL, OcrThread } from "#src/ocr/thread.ts";
import { createParsers } from "#src/registry.ts";
import { goldenPath, OCR_GOLDEN, readFixture } from "./support/fixtures.ts";
import { OCR_WORKER_SOURCE, parseWithOcr, readLanguageData, testOcrEngine } from "./support/ocr.ts";
import { errorCode, expectOk, parseBytes } from "./support/parse.ts";
import { SAMPLE_TEXT, sampleEml } from "./support/samples.ts";
import { drawText, encodePng } from "./support/text-image.ts";
import { buildZip } from "./support/zip-builder.ts";

let engine: OcrEngine;
beforeAll(async () => {
  engine = await testOcrEngine();
});
afterAll(() => engine.close());

/** A PNG whose header declares `width` by `height` pixels, with no pixel data after it. */
function pngHeader(width: number, height: number): Uint8Array {
  const bytes = encodePng(drawText(["A"])).slice(0, 33);
  const data = new DataView(bytes.buffer);
  data.setUint32(16, width);
  data.setUint32(20, height);
  return bytes;
}

describe("OCR golden files", () => {
  for (const { file, mediaType } of OCR_GOLDEN) {
    test(`${file} reads to its golden text, with line positions and confidence`, async () => {
      const golden = await Bun.file(goldenPath(file)).json();
      const output = await parseWithOcr(engine, await readFixture(file), mediaType);
      expect(output).toEqual({ ok: true, value: golden });
      expect(ParseOutput.safeParse(golden).success).toBe(true);
      expect(golden.segments[0]).toMatchObject({ lineStart: 1, lineEnd: 2 });
      expect(golden.segments[0].confidence).toBeGreaterThan(50);
    }, 30_000);
  }

  test("an image's bytes decide its type, not its claim", async () => {
    const result = await parseWithOcr(engine, await readFixture("sample.tif"), MEDIA.png);
    expect(expectOk(result)).toMatchObject({
      mediaType: MEDIA.tiff,
      declaredMediaType: MEDIA.png,
    });
  }, 30_000);

  test("images inside a zip are read like any other entry", async () => {
    const zip = buildZip([{ name: "scans/page.png", data: await readFixture("sample.png") }]);
    const entry = expectOk(await parseWithOcr(engine, zip)).entries?.[0];
    expect(entry?.status).toBe("parsed");
    expect(entry?.segments[0]?.text).toBe("PATCH CRITICAL SYSTEMS\nWITHIN TWO DAYS");
  }, 30_000);
});

describe("without the OCR pack", () => {
  test("an image is recorded as needs_ocr, alone and inside a zip", async () => {
    const png = await readFixture("sample.png");
    expect(await parseBytes(png)).toEqual({
      ok: true,
      value: { mediaType: MEDIA.png, status: "needs_ocr", segments: [] },
    });
    const zip = buildZip([
      { name: "scan.tif", data: await readFixture("sample.tif") },
      { name: "anim.gif", data: "GIF89a" },
    ]);
    const entries = expectOk(await parseBytes(zip)).entries;
    expect(entries?.map((e) => [e.path[0], e.status])).toEqual([
      ["scan.tif", "needs_ocr"],
      ["anim.gif", "unsupported"],
    ]);
  });

  test("the worker still takes a declared image and answers needs_ocr", async () => {
    const parsers = createParsers();
    const claimable = parsers.map((parser) => parser.mediaType);
    expect(claimable).toEqual(expect.arrayContaining([MEDIA.png, MEDIA.jpeg, MEDIA.tiff]));
    const png = parsers.find((parser) => parser.mediaType === MEDIA.png);
    if (png === undefined) throw new Error("no parser claims image/png");
    expect(expectOk(await png.parse(await readFixture("sample.png"))).status).toBe("needs_ocr");
  });
});

describe("OCR limits", () => {
  test("an image whose header declares too many pixels is refused before decoding", async () => {
    expect(errorCode(await parseWithOcr(engine, pngHeader(5_000, 4_001)))).toBe(
      "SECURITY_LIMIT_EXCEEDED",
    );
    expect(errorCode(await parseWithOcr(engine, pngHeader(16_385, 10)))).toBe(
      "SECURITY_LIMIT_EXCEEDED",
    );
    const tight = { maxImagePixels: 1_000 };
    const png = await readFixture("sample.png");
    expect(errorCode(await parseWithOcr(engine, png, MEDIA.png, tight))).toBe(
      "SECURITY_LIMIT_EXCEEDED",
    );
  });

  test("an image past the time limit breaks it, and the next image starts a fresh thread", async () => {
    const png = await readFixture("sample.png");
    const slow = await parseWithOcr(engine, png, MEDIA.png, { maxOcrMs: 1 });
    expect(errorCode(slow)).toBe("SECURITY_LIMIT_EXCEEDED");
    expect(expectOk(await parseWithOcr(engine, png)).segments).toHaveLength(1);
  }, 30_000);

  test("inside a zip or an email, an image over a limit is a failed entry and the rest is read", async () => {
    const huge = pngHeader(100_000, 100_000);
    const zip = buildZip([
      { name: "notes.txt", data: SAMPLE_TEXT },
      { name: "huge.png", data: huge },
    ]);
    const zipped = expectOk(await parseWithOcr(engine, zip));
    expect(zipped.entries?.map((e) => [e.path[0], e.status, e.mediaType])).toEqual([
      ["notes.txt", "parsed", MEDIA.text],
      ["huge.png", "failed", MEDIA.png],
    ]);
    const eml = sampleEml({ name: "scan.png", type: "image/png", bytes: huge });
    const mail = expectOk(await parseWithOcr(engine, eml));
    expect(mail.segments.map((segment) => segment.text)).toContain("Synthetic body line.");
    expect(mail.entries?.map((e) => [e.path[0], e.status])).toEqual([["scan.png", "failed"]]);
    expect(errorCode(await parseWithOcr(engine, huge))).toBe("SECURITY_LIMIT_EXCEEDED");
  });

  test("inside a zip, an image past the time limit is a failed entry beside a read one", async () => {
    const png = await readFixture("sample.png");
    const zip = buildZip([
      { name: "slow.png", data: png },
      { name: "notes.txt", data: SAMPLE_TEXT },
    ]);
    const output = expectOk(await parseWithOcr(engine, zip, MEDIA.unknown, { maxOcrMs: 1 }));
    expect(output.entries?.map((e) => [e.path[0], e.status])).toEqual([
      ["slow.png", "failed"],
      ["notes.txt", "parsed"],
    ]);
  }, 30_000);

  test("a damaged image is unreadable and leaves the engine working", async () => {
    const damaged = pngHeader(400, 100);
    expect(errorCode(await parseWithOcr(engine, damaged))).toBe("INTERNAL_PARSE_FAILED");
    expect(expectOk(await parseWithOcr(engine, await readFixture("sample.png"))).segments).toEqual(
      expect.arrayContaining([expect.objectContaining({ lineStart: 1 })]),
    );
  }, 30_000);
});

/** How a job ended (`expect(job).rejects` hung on these jobs under bun 1.4.4). */
const outcome = (job: Promise<unknown>) =>
  job.then(
    () => "resolved",
    (error: Error) => error.message,
  );

/** The thread's own reason for rejecting a job. */
const reason = (job: Promise<unknown>) =>
  job.then(
    () => "resolved",
    (error: Error) => error.cause,
  );

/** What the adapter's refusal reads as once tesseract.js passes it back. */
const REFUSED = `Error: ${OCR_ADAPTER_REFUSAL}`;

describe("the OCR worker thread reaches nothing but its job", () => {
  const LOAD = { options: { lstmOnly: true, logging: false } };
  const loadByName = (langPath: string) => ({
    langs: ["eng"],
    options: { langPath, cacheMethod: "none", gzip: true, lstmOnly: true },
  });

  test("tesseract's download and file paths for language data are refused", async () => {
    const thread = new OcrThread();
    try {
      await thread.call("load", LOAD);
      // The adapter's own refusal, not a failed lookup or download, rejects both jobs.
      const url = thread.call("loadLanguage", loadByName("https://example.invalid/tessdata"));
      expect(await reason(url)).toBe(REFUSED);
      const file = thread.call("loadLanguage", loadByName(import.meta.dir));
      expect(await reason(file)).toBe(REFUSED);
      const inMemory = {
        ...loadByName(""),
        langs: [{ code: "eng", data: await readLanguageData() }],
      };
      expect(await thread.call("loadLanguage", inMemory)).toEqual(inMemory.langs);
    } finally {
      await thread.stop();
    }
  }, 30_000);

  test("the thread's network APIs are refused before tesseract.js loads", async () => {
    const source = await Bun.file(OCR_WORKER_SOURCE).text();
    expect(firstImport(source)).toBe('import "#src/ocr/offline.ts";');
    const probe = new Worker(Bun.resolveSync("./support/offline-worker-probe.ts", import.meta.dir));
    const answers = await new Promise<{ globals: string[]; bun: string[] }>((resolve) => {
      probe.onmessage = (event) => resolve(event.data);
    });
    await probe.terminate();
    expect([...answers.globals, ...answers.bun].every((a) => a === "refused")).toBe(true);
  });

  test("a stopped thread rejects every job", async () => {
    const thread = new OcrThread();
    await thread.stop();
    expect(await outcome(thread.call("load", LOAD))).toBe("OCR thread stopped");
  });
});

describe("OCR segments", () => {
  test("one segment per paragraph, numbering lines across the image", () => {
    expect(
      ocrSegments([
        { lines: ["Access control", "policy"], confidence: 91.6 },
        { lines: ["Reviewed"], confidence: 40.2 },
      ]),
    ).toEqual([
      { text: "Access control\npolicy", lineStart: 1, lineEnd: 2, confidence: 92 },
      { text: "Reviewed", lineStart: 3, lineEnd: 3, confidence: 40 },
    ]);
  });

  test("blank lines and paragraphs, and anything that is not a result, are dropped", () => {
    const line = (text: unknown) => ({ text });
    const blocks = [
      { paragraphs: [{ confidence: 80, lines: [line("Kept\n"), line("  \n"), line(7)] }] },
      { paragraphs: [{ lines: [line("\n")] }, "junk"] },
    ];
    expect(paragraphsOf({ blocks })).toEqual([{ lines: ["Kept"], confidence: 80 }]);
    expect(paragraphsOf({ blocks: null })).toEqual([]);
    expect(paragraphsOf("junk")).toEqual([]);
    const confidences = [Number.NaN, Number.POSITIVE_INFINITY, -5, 140, "90"].map((confidence) =>
      paragraphsOf({ blocks: [{ paragraphs: [{ confidence, lines: [line("x")] }] }] }),
    );
    expect(confidences.map((p) => p[0]?.confidence)).toEqual([0, 0, 0, 100, 0]);
  });
});

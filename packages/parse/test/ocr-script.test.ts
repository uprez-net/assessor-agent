import { afterAll, beforeAll, describe, expect, test } from "bun:test";
import { existsSync } from "node:fs";
import { mkdtemp, rm } from "node:fs/promises";
import { tmpdir } from "node:os";
import { dirname, join } from "node:path";
import { createOcrEngine, type OcrEngineOptions } from "#src/ocr/engine.ts";
import { OCR_WORKER_BUNDLED, ocrWorkerPath } from "#src/ocr/script.ts";
import { OcrThread } from "#src/ocr/thread.ts";
import { OCR_WORKER_SOURCE, readLanguageData } from "./support/ocr.ts";
import { drawText, encodePng } from "./support/text-image.ts";

/** A script that, if a thread ever ran it, would leave `marker` behind. */
let dir: string;
let probe: string;
let marker: string;
beforeAll(async () => {
  dir = await mkdtemp(join(tmpdir(), "aa-ocr-script-"));
  probe = join(dir, "probe.ts");
  marker = join(dir, "ran");
  await Bun.write(
    probe,
    `import { writeFileSync } from "node:fs"; writeFileSync(${JSON.stringify(marker)}, "x");\n`,
  );
});
afterAll(() => rm(dir, { recursive: true, force: true }));

describe("the OCR thread's script", () => {
  test("is the source file beside the thread module, or the one compiled into the binary", () => {
    expect(ocrWorkerPath(dirname(OCR_WORKER_SOURCE))).toBe(OCR_WORKER_SOURCE);
    expect(ocrWorkerPath("/$bunfs/root")).toBe(join("/$bunfs/root", OCR_WORKER_BUNDLED));
    expect(ocrWorkerPath("B:\\~BUN\\root")).toMatch(/^B:\\~BUN\\root[\\/]ocr-worker\.js$/);
  });

  test("cannot be steered through a writable Bun.main or Bun.resolveSync", async () => {
    const runtime = Bun as { main: string; resolveSync: typeof Bun.resolveSync };
    const { main, resolveSync } = runtime;
    runtime.main = `/$bunfs/../${dir}/aa`;
    runtime.resolveSync = () => probe;
    try {
      await Bun.write(join(dir, OCR_WORKER_BUNDLED), await Bun.file(probe).text());
      const thread = new OcrThread();
      try {
        const loaded = await thread.call("load", { options: { lstmOnly: true, logging: false } });
        expect(loaded).toEqual({ loaded: true });
      } finally {
        await thread.stop();
      }
    } finally {
      runtime.main = main;
      runtime.resolveSync = resolveSync;
    }
    expect(Bun.main).toBe(main);
    expect(existsSync(marker)).toBe(false);
  }, 30_000);

  test("cannot be chosen by a caller of OcrThread", async () => {
    expect(OcrThread.length).toBe(0);
    const Unchecked = OcrThread as unknown as new (script: string) => OcrThread;
    const thread = new Unchecked(probe);
    try {
      // The real worker answers tesseract.js's `load` job; the probe would never answer.
      const loaded = await thread.call("load", { options: { lstmOnly: true, logging: false } });
      expect(loaded).toEqual({ loaded: true });
    } finally {
      await thread.stop();
    }
    expect(existsSync(marker)).toBe(false);
  }, 30_000);

  test("cannot be chosen by a caller of createOcrEngine", async () => {
    // @ts-expect-error The engine takes no worker script.
    const options: OcrEngineOptions = { languageData: await readLanguageData(), workerPath: probe };
    const engine = createOcrEngine(options);
    try {
      const result = await engine.recognize(encodePng(drawText(["ACCESS CONTROL"])), 30_000);
      expect(result.ok && result.value.flatMap((p) => p.lines)).toEqual(["ACCESS CONTROL"]);
    } finally {
      await engine.close();
    }
    expect(existsSync(marker)).toBe(false);
  }, 60_000);
});

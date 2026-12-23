import { describe, expect, test } from "bun:test";
import { mkdtemp, rm } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { bundledAssets, OCR_ASSETS, OCR_SELF_TEST_TEXT } from "@aa/assets";
import { drawText, encodePng, goldenPath, OCR_GOLDEN } from "@aa/parse/testing";
import { checkOcr } from "#src/doctor/ocr-check.ts";
import { BINARY, withCompiledBinary } from "./compiled-binary.ts";
import { parseFixture, SOURCE } from "./parse-fixtures.ts";

const NO_OCR_PACK: [string, ...string[]] = [
  process.execPath,
  join(import.meta.dir, "no-ocr-worker.ts"),
];
const COMPILED: [string, ...string[]] = [BINARY, "__parse"];
const CAN_UNSHARE =
  process.platform === "linux" &&
  Bun.spawnSync(["unshare", "-rn", "true"], { stdout: "ignore", stderr: "ignore" }).exitCode === 0;

async function expectGoldens(command: [string, ...string[]]) {
  for (const { file, mediaType } of OCR_GOLDEN) {
    const golden = JSON.parse(await Bun.file(goldenPath(file)).text());
    expect(await parseFixture(file, "application/octet-stream", command)).toEqual({
      ok: true,
      value: { ...golden, mediaType },
    });
  }
}

describe("OCR pack wiring", () => {
  test("the embedded self-test image is the synthetic text it claims", async () => {
    const image = bundledAssets.readBytes(OCR_ASSETS.selfTestImage);
    expect(image.ok && image.value).toEqual(encodePng(drawText(OCR_SELF_TEST_TEXT)));
  });
});

describe("OCR through the parse sandbox from source", () => {
  test("reads the image goldens with the embedded language data", async () => {
    await expectGoldens(SOURCE);
  }, 60_000);

  test("without the OCR pack, images are recorded as needing OCR", async () => {
    expect(await parseFixture("sample.png", "image/png", NO_OCR_PACK)).toEqual({
      ok: true,
      value: { mediaType: "image/png", segments: [], status: "needs_ocr" },
    });
  }, 30_000);

  test("the doctor check reads the self-test image", async () => {
    expect(await checkOcr({ command: SOURCE, assets: bundledAssets })).toMatchObject({
      name: "ocr",
      status: "ok",
    });
  }, 60_000);
});

withCompiledBinary();

describe("OCR in the compiled binary (worker thread and WASM core embedded)", () => {
  test("reads the image goldens", async () => {
    await expectGoldens(COMPILED);
  }, 60_000);

  test("aa doctor in the binary passes the OCR check", async () => {
    expect(await doctorOcrStatus([])).toBe("ok");
  }, 60_000);

  /** Where user namespaces are allowed (CI smoke also runs it with `sudo unshare -n`). */
  test.skipIf(!CAN_UNSHARE)(
    "passes it with networking blocked",
    async () => {
      expect(await doctorOcrStatus(["unshare", "-rn"])).toBe("ok");
    },
    60_000,
  );
});

async function doctorOcrStatus(prefix: string[]): Promise<string | undefined> {
  // A data folder of the test's own: inside `unshare -rn` the user is the namespace's root, whose
  // home (/root) the real user cannot read.
  const dataDir = await mkdtemp(join(tmpdir(), "aa-doctor-ocr-"));
  const child = Bun.spawn([...prefix, BINARY, "doctor", "--offline", "--json"], {
    env: { PATH: process.env.PATH ?? "", AA_DATA_DIR: dataDir },
    stdin: "ignore",
    stdout: "pipe",
    stderr: "pipe",
  });
  const [stdout, stderr, code] = await Promise.all([
    new Response(child.stdout).text(),
    new Response(child.stderr).text(),
    child.exited,
  ]);
  await rm(dataDir, { recursive: true, force: true });
  const checks: DoctorCheckJson[] = stdout.trim() === "" ? [] : JSON.parse(stdout).checks;
  // A failure names the checks that failed, so a host that differs says how.
  const failed = checks.filter((c) => c.status === "failed").map((c) => `${c.name}: ${c.detail}`);
  expect({ code, failed, stderr: code === 0 ? "" : stderr }).toEqual({
    code: 0,
    failed: [],
    stderr: "",
  });
  return checks.find((c) => c.name === "ocr")?.status;
}

interface DoctorCheckJson {
  readonly name: string;
  readonly status: string;
  readonly detail?: string;
}

import { afterAll, describe, expect, test } from "bun:test";
import { mkdirSync, rmSync, writeFileSync } from "node:fs";
import { dirname, join } from "node:path";
import { parseSums } from "@aa/core";
import { REPO_ROOT } from "@aa/tools-build/run";
import { TARGETS } from "@aa/tools-build/targets";
import { EMBEDDED_DATA } from "@aa/tools-checks/embedded-data";
import { BUNDLE_DOCS, binaryPath, licenceFiles, missingFiles, requiredFiles } from "#src/bundle.ts";
import { repo } from "#src/context.ts";
import { listFiles, sha256File } from "#src/files.ts";
import { readInventory } from "#src/inventory.ts";
import { licenceTextsToShip } from "#src/licence-report.ts";
import { packageNotices } from "#src/third-party.ts";

describe("bundle layout", () => {
  test("needs every target's binary, the SBOM and the licence report", () => {
    expect(requiredFiles()).toEqual([
      "bun-linux-x64/aa",
      "bun-linux-arm64/aa",
      "bun-linux-x64-musl/aa",
      "bun-linux-arm64-musl/aa",
      "bun-darwin-x64/aa",
      "bun-darwin-arm64/aa",
      "bun-windows-x64/aa.exe",
      "bun-windows-arm64/aa.exe",
      "sbom.cdx.json",
      "LICENCES.md",
    ]);
  });

  test("names what a release folder lacks", () => {
    const present = [...requiredFiles(), "bun-linux-x64/aa.map"].filter(
      (path) => path !== "bun-windows-arm64/aa.exe" && path !== "LICENCES.md",
    );
    expect(missingFiles(present)).toEqual(["bun-windows-arm64/aa.exe", "LICENCES.md"]);
    expect(missingFiles(requiredFiles())).toEqual([]);
  });

  test("needs the licence texts and third-party notices the report names (#113)", () => {
    const notices = [
      {
        pkg: { name: "x", version: "1.0.0" },
        files: [{ source: "node_modules/x/LICENSE", target: "third-party/x@1.0.0/LICENSE" }],
      },
    ] as unknown as Parameters<typeof licenceFiles>[1];
    const licences = licenceFiles(["Apache-2.0"], notices);
    expect(licences).toEqual(["LICENCE-Apache-2.0.txt", "third-party/x@1.0.0/LICENSE"]);
    expect(missingFiles(requiredFiles(), undefined, licences)).toEqual(licences);
    expect(missingFiles(requiredFiles(undefined, licences), undefined, licences)).toEqual([]);
  });

  test("ships the install, model setup, providers and support guides from docs/", async () => {
    expect(BUNDLE_DOCS.map((doc) => doc.target)).toEqual([
      "INSTALL.md",
      "INSTALLERS.md",
      "MODEL-SETUP.md",
      "PROVIDERS.md",
      "SUPPORT.md",
    ]);
    for (const doc of BUNDLE_DOCS) {
      expect(await Bun.file(join(REPO_ROOT, doc.source)).exists()).toBe(true);
    }
    const install = await Bun.file(join(REPO_ROOT, "docs/offline-install.md")).text();
    for (const target of TARGETS) expect(install).toContain(`\`${target}\``);
    const models = await Bun.file(join(REPO_ROOT, "docs/model-setup.md")).text();
    expect(models).toContain("## llama.cpp `llama-server` (default)");
    expect(models).toContain("## Ollama");
  });
});

/** Runs the release CLI from the repo root, as the workflow does. */
async function release(...args: string[]): Promise<{ code: number; stdout: string }> {
  const proc = Bun.spawn([process.execPath, "tools/release/src/cli.ts", ...args], {
    cwd: REPO_ROOT,
    stdout: "pipe",
    stderr: "pipe",
  });
  const stdout = await new Response(proc.stdout).text();
  return { code: await proc.exited, stdout };
}

describe("release bundle (end to end, synthetic release folder)", () => {
  const outDir = `dist/test-bundle-${process.pid}`;
  const dir = join(REPO_ROOT, outDir);
  afterAll(() => rmSync(dir, { recursive: true, force: true }));

  /** The licence files this checkout's `licences` step writes, which `bundle` checks for. */
  const packages = readInventory(repo)?.packages ?? [];
  const licences = licenceFiles(
    licenceTextsToShip(packages, EMBEDDED_DATA),
    packageNotices(repo, packages),
  );

  /** Fake binaries and reports: the bundle step reads none of their content. */
  function writeRelease(skip: string | undefined): void {
    rmSync(dir, { recursive: true, force: true });
    for (const path of requiredFiles(undefined, licences).filter((p) => p !== skip)) {
      mkdirSync(dirname(join(dir, path)), { recursive: true });
      writeFileSync(join(dir, path), `synthetic ${path}\n`);
    }
  }

  test("fails, naming the file, on an incomplete release folder", async () => {
    writeRelease(binaryPath("bun-darwin-arm64"));
    const { code, stdout } = await release("bundle", "--out", outDir);
    expect(code).toBe(1);
    expect(stdout).toContain(`missing: ${outDir}/bun-darwin-arm64/aa`);
    expect(listFiles(dir)).not.toContain("INSTALL.md");
  });

  test("fails, naming it, when a licence text the report names is missing (#113)", async () => {
    writeRelease("LICENCE-Apache-2.0.txt");
    const { code, stdout } = await release("bundle", "--out", outDir);
    expect(code).toBe(1);
    expect(stdout).toContain(`missing: ${outDir}/LICENCE-Apache-2.0.txt`);
  });

  test("adds the guides, and checksums then list every file of the bundle", async () => {
    writeRelease(undefined);
    expect((await release("bundle", "--out", outDir)).code).toBe(0);
    expect(await Bun.file(join(dir, "INSTALL.md")).text()).toBe(
      await Bun.file(join(REPO_ROOT, "docs/offline-install.md")).text(),
    );
    expect((await release("checksums", "--out", outDir)).code).toBe(0);
    const sums = parseSums(await Bun.file(join(dir, "SHA256SUMS")).text());
    if (!sums.ok) throw new Error(sums.message);
    const listed = sums.digests.map((digest) => digest.path);
    expect(listed).toEqual(listFiles(dir).filter((path) => path !== "SHA256SUMS"));
    expect(listed).toContain("MODEL-SETUP.md");
    const binary = sums.digests.find((digest) => digest.path === "bun-windows-x64/aa.exe");
    expect(binary?.sha256).toBe(await sha256File(join(dir, "bun-windows-x64/aa.exe")));
  });
});

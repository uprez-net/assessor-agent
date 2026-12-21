import { existsSync, mkdirSync, readFileSync, rmSync } from "node:fs";
import { dirname, join } from "node:path";
import { type FileDigest, parseSums, SUMS_FILE } from "@aa/core";
import { runBuild } from "@aa/tools-build/run";
import type { Target } from "@aa/tools-build/targets";
import { EMBEDDED_DATA } from "@aa/tools-checks/embedded-data";
import { BUNDLE_DOCS, licenceFiles, missingFiles } from "#src/bundle.ts";
import { CARGO_LOCK, parseCargoLock } from "#src/cargo-lock.ts";
import { compareSums, describeDiff, isIdentical } from "#src/checksums.ts";
import type { Command } from "#src/cli-args.ts";
import {
  fromRoot,
  inRealDist,
  ReleaseError,
  readProduct,
  repo,
  resolveEpoch,
  runtimeVersion,
  say,
} from "#src/context.ts";
import { epochToIso, reproducibleEnv } from "#src/epoch.ts";
import { listFiles, writeSums } from "#src/files.ts";
import { buildInstallers } from "#src/installer/build.ts";
import { stageDesktop } from "#src/installer/desktop-stage.ts";
import { readInventory } from "#src/inventory.ts";
import {
  disallowed,
  formatLicenceReport,
  LICENCE_REPORT_FILE,
  LICENCE_TEXTS,
  licenceTextFile,
  licenceTextsToShip,
} from "#src/licence-report.ts";
import { checkPr, notes, prepare } from "#src/release-pr.ts";
import { buildSbom, formatSbom, SBOM_FILE } from "#src/sbom.ts";
import { type PackageNotices, packageNotices, THIRD_PARTY_DIR } from "#src/third-party.ts";

/** Exit codes of the CLI contract: 1 for something the user can fix, 3 for a failed build. */
export const EXIT_USER = 1;
export const EXIT_INTERNAL = 3;

/** Writes SHA256SUMS for a release folder, once it and the file are checked to stay in dist/. */
function writeSumsIn(outDir: string): Promise<FileDigest[]> {
  inRealDist(join(outDir, SUMS_FILE));
  return writeSums(inRealDist(outDir));
}

/** Builds the targets into an emptied release folder with a fixed epoch, time zone and locale. */
async function build(outDir: string, targets: readonly Target[]): Promise<number> {
  const env = reproducibleEnv(process.env, resolveEpoch(process.env));
  rmSync(inRealDist(outDir), { recursive: true, force: true });
  say(`SOURCE_DATE_EPOCH=${env.SOURCE_DATE_EPOCH}`);
  for (const target of targets) {
    if (!(await runBuild(target, { outDir, env }))) return EXIT_INTERNAL;
  }
  return 0;
}

/** Two clean builds into separate folders; fails unless every file has the same SHA-256. */
async function reproduce(targets: readonly Target[]): Promise<number> {
  const sums: FileDigest[][] = [];
  for (const side of ["a", "b"]) {
    const outDir = `dist/reproduce/${side}`;
    const code = await build(outDir, targets);
    if (code !== 0) return code;
    sums.push(await writeSumsIn(outDir));
  }
  return reportComparison(sums[0] ?? [], sums[1] ?? []);
}

function reportComparison(first: readonly FileDigest[], second: readonly FileDigest[]): number {
  const diff = compareSums(first, second);
  if (isIdentical(diff)) {
    say(`reproducible: ${first.length} files have identical SHA-256 in both builds`);
    return 0;
  }
  for (const line of describeDiff(diff)) say(line);
  say("not reproducible: the builds differ");
  return EXIT_USER;
}

async function readSums(path: string): Promise<readonly FileDigest[]> {
  const file = Bun.file(path);
  if (!(await file.exists())) throw new ReleaseError(`no such checksums file: ${path}`);
  const parsed = parseSums(await file.text());
  if (!parsed.ok) throw new ReleaseError(`${path}: ${parsed.message}`);
  return parsed.digests;
}

function inventory() {
  const packages = readInventory(repo);
  if (packages === undefined) throw new ReleaseError("bun.lock is missing or cannot be parsed");
  return packages;
}

async function writeOut(outDir: string, name: string, text: string): Promise<void> {
  const target = inRealDist(join(outDir, name));
  mkdirSync(dirname(target), { recursive: true });
  await Bun.write(target, text);
  say(`wrote ${outDir}/${name}`);
}

/** The full text of a licence the release ships. */
function licenceText(spdx: string): string {
  const path = LICENCE_TEXTS.get(spdx);
  const text = path === undefined ? undefined : repo.readText(path);
  if (text === undefined) throw new ReleaseError(`no licence text for ${spdx} (LICENCE_TEXTS)`);
  return text;
}

/** Copies each shipped package's licence and notice files into a fresh third-party/ folder. */
async function writeNotices(outDir: string, notices: readonly PackageNotices[]): Promise<void> {
  rmSync(inRealDist(join(outDir, THIRD_PARTY_DIR)), { recursive: true, force: true });
  const files = notices.flatMap((entry) => entry.files);
  for (const file of files) {
    const bytes = repo.readBytes(file.source);
    if (bytes === undefined) throw new ReleaseError(`cannot read ${file.source}`);
    await Bun.write(inRealDist(join(outDir, file.target)), bytes);
  }
  say(
    `wrote ${outDir}/${THIRD_PARTY_DIR}/ (${files.length} files from ${notices.length} packages)`,
  );
}

/** The licence texts and notice files the `licences` step writes for this checkout's bun.lock. */
function shippedLicenceFiles(): string[] {
  const { packages } = inventory();
  return licenceFiles(licenceTextsToShip(packages, EMBEDDED_DATA), packageNotices(repo, packages));
}

/**
 * Turns a built release folder into the offline bundle: checks that every target's binary, the
 * SBOM, the licence report and the licence texts and notices it names are there, then adds the
 * guides. `checksums` runs after it.
 */
async function bundle(outDir: string): Promise<number> {
  const dir = fromRoot(outDir);
  const present = existsSync(dir) ? listFiles(dir) : [];
  const missing = missingFiles(present, undefined, shippedLicenceFiles());
  for (const path of missing) say(`missing: ${outDir}/${path}`);
  if (missing.length > 0) {
    say("not a complete release folder: run build, sbom and licences into it first");
    return EXIT_USER;
  }
  for (const doc of BUNDLE_DOCS) {
    const text = repo.readText(doc.source);
    if (text === undefined) throw new ReleaseError(`no such guide: ${doc.source}`);
    await writeOut(outDir, doc.target, text);
  }
  return 0;
}

/** Runs one parsed command and returns its exit code. */
export async function run(command: Command): Promise<number> {
  switch (command.name) {
    case "build":
      return build(command.outDir, command.targets);
    case "reproduce":
      return reproduce(command.targets);
    case "sbom": {
      const timestamp = epochToIso(resolveEpoch(process.env));
      const crates = parseCargoLock(readFileSync(CARGO_LOCK, "utf8"));
      const sbom = buildSbom(
        readProduct(undefined),
        runtimeVersion(),
        timestamp,
        inventory(),
        crates,
      );
      await writeOut(command.outDir, SBOM_FILE, formatSbom(sbom));
      return 0;
    }
    case "licences": {
      const { packages } = inventory();
      const notices = packageNotices(repo, packages);
      await writeOut(
        command.outDir,
        LICENCE_REPORT_FILE,
        formatLicenceReport(
          readProduct(undefined),
          runtimeVersion(),
          packages,
          EMBEDDED_DATA,
          notices,
        ),
      );
      for (const spdx of licenceTextsToShip(packages, EMBEDDED_DATA)) {
        await writeOut(command.outDir, licenceTextFile(spdx), licenceText(spdx));
      }
      await writeNotices(command.outDir, notices);
      const bad = disallowed(packages);
      for (const pkg of bad) {
        const id = `${pkg.name}@${pkg.version}`;
        say(
          pkg.verdict === "not-installed"
            ? `not installed: ${id}; run bun install --frozen-lockfile`
            : `not allowed: ${id} (${pkg.licence ?? "none"})`,
        );
      }
      return bad.length === 0 ? 0 : EXIT_USER;
    }
    case "bundle":
      return bundle(command.outDir);
    case "checksums": {
      const digests = await writeSumsIn(command.outDir);
      say(`wrote ${command.outDir}/${SUMS_FILE} (${digests.length} files)`);
      return 0;
    }
    case "installer":
      return buildInstallers(command);
    case "desktop":
      return stageDesktop(command);
    case "compare":
      return reportComparison(await readSums(command.first), await readSums(command.second));
    case "version":
      say(readProduct(command.tag).version);
      return 0;
    case "prepare":
      return prepare();
    case "check-pr":
      return checkPr(command.base);
    case "notes":
      return notes();
  }
}

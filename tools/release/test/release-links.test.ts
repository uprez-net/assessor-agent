import { afterAll, beforeAll, describe, expect, test } from "bun:test";
import { mkdir, mkdtemp, readdir, rm, symlink, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { REPO_ROOT } from "@aa/tools-build/run";
import { run } from "#src/commands.ts";

/** A folder under dist/ for this file's links, and a folder outside the repo they point at. */
const BASE = `dist/release-links-${Bun.randomUUIDv7()}`;
const REFUSED = /leads out of dist\/ through a symbolic link/;
let outside = "";

beforeAll(async () => {
  outside = await mkdtemp(join(tmpdir(), "aa-release-outside-"));
  await writeFile(join(outside, "keep.txt"), "not the release tool's to delete\n");
  await mkdir(join(REPO_ROOT, BASE, "real"), { recursive: true });
  await symlink(outside, join(REPO_ROOT, BASE, "link"), "junction");
  await symlink(join(outside, "sums"), join(REPO_ROOT, BASE, "real", "SHA256SUMS"), "junction");
});

afterAll(async () => {
  await rm(join(REPO_ROOT, BASE), { recursive: true, force: true });
  await rm(outside, { recursive: true, force: true });
});

describe("the release tool and links under dist/ (#106)", () => {
  test("build refuses a folder that a link sends elsewhere, and deletes nothing", async () => {
    const built = run({ name: "build", outDir: `${BASE}/link`, targets: [] });
    await expect(built).rejects.toThrow(REFUSED);
    expect(await readdir(outside)).toEqual(["keep.txt"]);
  });

  test("checksums refuses such a folder, and a checksums file that is a link", async () => {
    await expect(run({ name: "checksums", outDir: `${BASE}/link` })).rejects.toThrow(REFUSED);
    await expect(run({ name: "checksums", outDir: `${BASE}/real` })).rejects.toThrow(REFUSED);
    expect(await readdir(outside)).toEqual(["keep.txt"]);
  });
});

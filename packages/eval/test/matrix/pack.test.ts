import { describe, expect, test } from "bun:test";
import { mkdtemp, rm, symlink } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import type { EvalLabels } from "@aa/core";
import { errorCode, unwrap } from "@aa/store/testing";
import { readLabels } from "#src/labels.ts";
import { checkSyntheticPack, PACK_DIR } from "#src/pack.ts";
import { LABELS_DIR } from "../support/pack/fixtures.ts";

/** Only the bundled synthetic pack may reach a model (owner decision on #110). */

const labels = unwrap(await readLabels(LABELS_DIR));

const refused = async (dir: string, with_: EvalLabels = labels) =>
  errorCode(await checkSyntheticPack(dir, with_));

describe("checkSyntheticPack", () => {
  test("accepts the bundled pack, also through a link to it", async () => {
    unwrap(await checkSyntheticPack(PACK_DIR, labels));
    const dir = await mkdtemp(join(tmpdir(), "aa-eval-pack-test-"));
    try {
      await symlink(PACK_DIR, join(dir, "pack"), "junction");
      unwrap(await checkSyntheticPack(join(dir, "pack"), labels));
      expect(await refused(dir)).toBe("SECURITY_REFUSED");
    } finally {
      await rm(dir, { recursive: true, force: true });
    }
  });

  test("refuses any other folder, a part of the pack, or a missing one", async () => {
    for (const dir of [
      tmpdir(),
      join(PACK_DIR, "policies"),
      join(PACK_DIR, "..", "labels"),
      join(PACK_DIR, "missing"),
    ]) {
      expect(await refused(dir)).toBe("SECURITY_REFUSED");
    }
  });

  test("refuses when the files differ from what the labels list", async () => {
    const fewer = { ...labels, files: labels.files.slice(1) };
    const more = { ...labels, files: [...labels.files, { ...labels.files[0], path: "extra.txt" }] };
    expect(await refused(PACK_DIR, fewer as EvalLabels)).toBe("SECURITY_REFUSED");
    expect(await refused(PACK_DIR, more as EvalLabels)).toBe("SECURITY_REFUSED");
  });

  test("refuses labels that do not mark the pack synthetic and NC", async () => {
    const classified = { ...labels, pack: { ...labels.pack, classification: "OS" } };
    const real = { ...labels, pack: { ...labels.pack, synthetic: false } };
    expect(await refused(PACK_DIR, classified as unknown as EvalLabels)).toBe("SECURITY_REFUSED");
    expect(await refused(PACK_DIR, real as unknown as EvalLabels)).toBe("SECURITY_REFUSED");
  });
});

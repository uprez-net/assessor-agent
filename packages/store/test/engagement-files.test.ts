import { describe, expect, test } from "bun:test";
import { mkdir, readdir, stat, symlink, writeFile } from "node:fs/promises";
import { join } from "node:path";
import {
  destructionRecordPath,
  engagementPaths,
  readDestructionRecord,
  readManifest,
  removeDestructionRecord,
  removeEngagementFolder,
  setAsideManifest,
  shredManifest,
  writeDestructionRecord,
  writeManifest,
} from "#src/index.ts";
import { shredFile } from "#src/plain-file.ts";
import { errorCode, tempDataRoot, unwrap } from "./support/session.ts";

const posix = process.platform !== "win32";

async function paths() {
  const dataRoot = await tempDataRoot();
  const id = Bun.randomUUIDv7();
  const engagement = unwrap(engagementPaths(dataRoot, id));
  await mkdir(engagement.root, { recursive: true });
  return { dataRoot, id, engagement };
}

describe("engagement.toml on disk", () => {
  test("is read back as written (0600), and is null before it exists", async () => {
    const { engagement } = await paths();
    expect(unwrap(await readManifest(engagement))).toBeNull();
    unwrap(await writeManifest(engagement, 'id = "x"\n'));
    expect(unwrap(await readManifest(engagement))).toBe('id = "x"\n');
    if (posix) expect((await stat(engagement.manifest)).mode & 0o777).toBe(0o600);
  });

  test("a file far larger than any manifest is refused as tampering", async () => {
    const { engagement } = await paths();
    await writeFile(engagement.manifest, "x".repeat(64 * 1024 + 1));
    expect(errorCode(await readManifest(engagement))).toBe("SECURITY_TAMPER_DETECTED");
  });

  test("shredding overwrites and removes it; a missing manifest is ok", async () => {
    const { engagement } = await paths();
    unwrap(await writeManifest(engagement, "secret wraps"));
    unwrap(await shredManifest(engagement));
    expect(await Bun.file(engagement.manifest).exists()).toBe(false);
    unwrap(await shredManifest(engagement));
    unwrap(await removeEngagementFolder(engagement));
    unwrap(await removeEngagementFolder(engagement));
    expect(await Bun.file(engagement.root).exists()).toBe(false);
  });

  test("setting it aside moves it whole; shredding then removes it, and one left in place", async () => {
    const { engagement } = await paths();
    expect(errorCode(await setAsideManifest(engagement))).toBe("INTERNAL_IO");
    unwrap(await writeManifest(engagement, "secret wraps"));
    unwrap(await setAsideManifest(engagement));
    expect(unwrap(await readManifest(engagement))).toBeNull();
    expect(await Bun.file(engagement.destroying).text()).toBe("secret wraps");
    unwrap(await writeManifest(engagement, "an older layout"));
    unwrap(await shredManifest(engagement));
    expect(await readdir(engagement.root)).toEqual([]);
  });

  test("shredding refuses a folder", async () => {
    const { engagement } = await paths();
    const folder = join(engagement.root, "a-folder");
    await mkdir(folder);
    expect(errorCode(await shredFile(folder))).toBe("INTERNAL_IO");
  });

  test.skipIf(process.env.AA_NO_FILE_LINKS === "1")(
    "shredding refuses a symlink and leaves the target alone",
    async () => {
      const { dataRoot, engagement } = await paths();
      const target = join(dataRoot, "elsewhere.txt");
      await writeFile(target, "not ours");
      await symlink(target, engagement.manifest);
      expect(errorCode(await shredManifest(engagement))).toBe("INTERNAL_IO");
      expect(await Bun.file(target).text()).toBe("not ours");
    },
  );
});

describe("destruction records on disk", () => {
  test("live in destroyed/<id>.json, outside the engagement folder", async () => {
    const { dataRoot, id } = await paths();
    expect(unwrap(await readDestructionRecord(dataRoot, id))).toBeNull();
    const path = unwrap(await writeDestructionRecord(dataRoot, id, "{}\n"));
    expect(path).toBe(unwrap(destructionRecordPath(dataRoot, id)));
    expect(path).toBe(join(dataRoot, "destroyed", `${id}.json`));
    expect(unwrap(await readDestructionRecord(dataRoot, id))).toBe("{}\n");
    if (posix) {
      expect((await stat(path)).mode & 0o777).toBe(0o600);
      expect((await stat(join(dataRoot, "destroyed"))).mode & 0o777).toBe(0o700);
    }
    unwrap(await removeDestructionRecord(dataRoot, id));
    unwrap(await removeDestructionRecord(dataRoot, id));
    expect(await readdir(join(dataRoot, "destroyed"))).toEqual([]);
  });

  test("a malformed id never becomes a path", async () => {
    const dataRoot = await tempDataRoot();
    for (const id of ["../x", "", "x/y"]) {
      expect(errorCode(destructionRecordPath(dataRoot, id))).toBe("USER_INVALID_ARGUMENT");
      expect(errorCode(await writeDestructionRecord(dataRoot, id, "{}"))).toBe(
        "USER_INVALID_ARGUMENT",
      );
    }
  });
});

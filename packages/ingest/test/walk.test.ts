import { describe, expect, test } from "bun:test";
import { chmod, lstat, mkdir, realpath, symlink } from "node:fs/promises";
import { dirname, join } from "node:path";
import { errorCode, unwrap } from "@aa/audit/testing";
import { walkEvidence } from "#src/index.ts";
import { evidenceFolder } from "./support/engagement.ts";

const POSIX = process.platform !== "win32";
const FILE_LINKS = process.env.AA_NO_FILE_LINKS !== "1";
const mkfifo = (path: string) => Bun.spawnSync(["mkfifo", path]).exitCode === 0;

describe("walkEvidence", () => {
  test("finds regular files in name order with stored paths under the folder's name", async () => {
    const root = await evidenceFolder({
      "b.txt": "b",
      "a/z.txt": "z",
      "a/B.txt": "B",
      "Z.txt": "Z",
      "a/deeper/c.csv": "c,c",
    });
    const walked = unwrap(await walkEvidence(root));
    expect(walked.files.map((file) => [file.storedPath, file.sizeBytes])).toEqual([
      ["evidence/Z.txt", 1],
      ["evidence/a/B.txt", 1],
      ["evidence/a/deeper/c.csv", 3],
      ["evidence/a/z.txt", 1],
      ["evidence/b.txt", 1],
    ]);
    expect(walked.files[0]?.absolutePath).toBe(join(await realpath(root), "Z.txt"));
    expect(walked).toMatchObject({
      skipped: { symlink: 0, hidden: 0, special: 0 },
      folderProblems: [],
    });
  });

  test("skips hidden names unless asked, and never follows links below the root", async () => {
    const root = await evidenceFolder({
      "keep.txt": "k",
      ".DS_Store": "x",
      ".git/config": "x",
      "sub/.hidden.txt": "x",
    });
    const outside = await evidenceFolder({ "secret.txt": "outside" }, "outside");
    if (FILE_LINKS) await symlink(join(outside, "secret.txt"), join(root, "link.txt"));
    await symlink(outside, join(root, "linked-folder"), "junction");
    await symlink(root, join(root, "sub", "loop"), "junction");
    const links = FILE_LINKS ? 3 : 2;
    const walked = unwrap(await walkEvidence(root));
    expect(walked.files.map((file) => file.storedPath)).toEqual(["evidence/keep.txt"]);
    expect(walked.skipped).toEqual({ symlink: links, hidden: 3, special: 0 });

    const all = unwrap(await walkEvidence(root, { includeHidden: true }));
    expect(all.files.map((file) => file.storedPath)).toEqual([
      "evidence/.DS_Store",
      "evidence/.git/config",
      "evidence/keep.txt",
      "evidence/sub/.hidden.txt",
    ]);
    expect(all.skipped).toEqual({ symlink: links, hidden: 0, special: 0 });
  });

  test("follows a root that is itself a link, under the link's name", async () => {
    const root = await evidenceFolder({ "a.txt": "a" });
    const link = join(dirname(root), "pack");
    await symlink(root, link, "junction");
    const walked = unwrap(await walkEvidence(link));
    expect(walked.files.map((file) => file.storedPath)).toEqual(["pack/a.txt"]);
  });

  test("takes one file under its own name", async () => {
    const root = await evidenceFolder({ "report.pdf": "%PDF" });
    const walked = unwrap(await walkEvidence(join(root, "report.pdf")));
    const info = await lstat(join(root, "report.pdf"), { bigint: true });
    expect(walked.files).toEqual([
      {
        absolutePath: await realpath(join(root, "report.pdf")),
        storedPath: "report.pdf",
        sizeBytes: 4,
        identity: { dev: info.dev, ino: info.ino },
        folders: [],
      },
    ]);
  });

  test.if(FILE_LINKS)(
    "takes a file named through a link by the path of the file itself",
    async () => {
      const root = await evidenceFolder({ "report.pdf": "%PDF" });
      const link = join(dirname(root), "named.pdf");
      await symlink(join(root, "report.pdf"), link);
      const [file] = unwrap(await walkEvidence(link)).files;
      expect(file?.storedPath).toBe("named.pdf");
      expect(file?.absolutePath).toBe(await realpath(join(root, "report.pdf")));
    },
  );

  test.if(POSIX)("counts a pipe as special and refuses one as the root", async () => {
    const root = await evidenceFolder({ "a.txt": "a" });
    if (!mkfifo(join(root, "pipe"))) return;
    const walked = unwrap(await walkEvidence(root));
    expect(walked.skipped.special).toBe(1);
    expect(errorCode(await walkEvidence(join(root, "pipe")))).toBe("USER_INVALID_ARGUMENT");
  });

  test("refuses a path that does not exist", async () => {
    const root = await evidenceFolder({});
    expect(errorCode(await walkEvidence(join(root, "missing")))).toBe("USER_NOT_FOUND");
    expect(errorCode(await walkEvidence(join(root, "missing", "deeper")))).toBe("USER_NOT_FOUND");
  });

  test.if(POSIX && process.getuid?.() !== 0)(
    "reports a folder it cannot list and goes on; refuses an unreadable root",
    async () => {
      const root = await evidenceFolder({ "a.txt": "a", "locked/b.txt": "b", "z.txt": "z" });
      await chmod(join(root, "locked"), 0o000);
      try {
        const walked = unwrap(await walkEvidence(root));
        expect(walked.files.map((file) => file.storedPath)).toEqual([
          "evidence/a.txt",
          "evidence/z.txt",
        ]);
        expect(walked.folderProblems).toEqual([{ path: "evidence/locked", reason: "unreadable" }]);
        expect(errorCode(await walkEvidence(join(root, "locked")))).toBe("USER_INVALID_ARGUMENT");
      } finally {
        await chmod(join(root, "locked"), 0o700);
      }
    },
  );
});

test("an empty folder finds nothing", async () => {
  const root = await evidenceFolder({});
  await mkdir(join(root, "empty"));
  expect(unwrap(await walkEvidence(root)).files).toEqual([]);
});

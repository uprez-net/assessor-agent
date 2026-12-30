import { describe, expect, test } from "bun:test";
import { chmod, chown, mkdir, symlink } from "node:fs/promises";
import { join } from "node:path";
import { tempDataRoot } from "@aa/store/testing";
import { PASSPHRASE_FILE_WARNING, readPassphrase } from "#src/engagement/secrets.ts";
import { nonInteractivePrompter } from "#src/prompt/prompter.ts";
import { PASSPHRASE, privateFile, scriptedPrompter } from "./engagement-support.ts";

const POSIX = process.platform !== "win32";

/** Reads with `AA_PASSPHRASE_FILE` set to `path` (or unset), recording the warnings. */
async function read(path: string | undefined, answers: readonly string[] = []) {
  const warnings: string[] = [];
  const prompter = answers.length === 0 ? nonInteractivePrompter : scriptedPrompter(answers);
  const env = path === undefined ? {} : { AA_PASSPHRASE_FILE: path };
  const result = await readPassphrase(
    { env, prompter, warn: (line) => warnings.push(line) },
    "new",
  );
  return { result, warnings };
}

describe("the passphrase (AA_PASSPHRASE_FILE, or the terminal)", () => {
  test("a private file is read with every trailing line break removed, and a warning", async () => {
    const folder = await tempDataRoot();
    const endings = ["\n", "\r\n", "", "\n\n", "\r\n\r\n", "\r", "\n\r\n\r"];
    for (const ending of endings) {
      const { result, warnings } = await read(await privateFile(folder, `${PASSPHRASE}${ending}`));
      expect(result).toEqual({ ok: true, value: PASSPHRASE });
      expect(warnings).toEqual([PASSPHRASE_FILE_WARNING]);
    }
    const inside = await read(await privateFile(folder, `${PASSPHRASE}\n${PASSPHRASE}\n`));
    expect(inside.result).toEqual({ ok: true, value: `${PASSPHRASE}\n${PASSPHRASE}` });
  });

  test.skipIf(!POSIX)("a file others can read is refused", async () => {
    const path = await privateFile(await tempDataRoot(), PASSPHRASE);
    for (const mode of [0o640, 0o604, 0o644]) {
      await chmod(path, mode);
      const { result } = await read(path);
      expect(!result.ok && result.error.code).toBe("SECURITY_REFUSED");
    }
  });

  const codeOf = async (path: string) => {
    const { result } = await read(path);
    return !result.ok && result.error.code;
  };

  test("an empty, oversized, missing or non-regular file is refused", async () => {
    const folder = await tempDataRoot();
    expect(await codeOf(await privateFile(folder, "\n"))).toBe("USER_INVALID_ARGUMENT");
    expect(await codeOf(await privateFile(folder, "x".repeat(4097)))).toBe("USER_INVALID_ARGUMENT");
    expect(await codeOf(join(folder, "absent"))).toBe("USER_NOT_FOUND");
    const directory = join(folder, "a-folder");
    await mkdir(directory, { mode: 0o700 });
    expect(await codeOf(directory)).toBe("USER_INVALID_ARGUMENT");
  });

  test.skipIf(process.env.AA_NO_FILE_LINKS === "1")("a link to a file is refused", async () => {
    const folder = await tempDataRoot();
    const target = await privateFile(folder, PASSPHRASE);
    const link = join(folder, "a-link");
    await symlink(target, link);
    expect(await codeOf(link)).toBe("USER_INVALID_ARGUMENT");
  });

  test.skipIf(!POSIX)("a FIFO is refused at once, never waited on", async () => {
    const fifo = join(await tempDataRoot(), "a-fifo");
    expect(Bun.spawnSync(["mkfifo", "-m", "600", fifo]).exitCode).toBe(0);
    const { result } = await read(fifo);
    expect(!result.ok && result.error.code).toBe("USER_INVALID_ARGUMENT");
  });

  test.skipIf(!POSIX || process.getuid?.() !== 0)(
    "a file owned by another user is refused, even private (as root, which can chown)",
    async () => {
      const path = await privateFile(await tempDataRoot(), PASSPHRASE);
      await chown(path, 4242, 4242);
      const { result } = await read(path);
      expect(!result.ok && result.error.message).toBe(
        "AA_PASSPHRASE_FILE must belong to the user running aa",
      );
    },
  );

  test("an empty AA_PASSPHRASE_FILE is unset: the terminal is asked, twice for a new one", async () => {
    const prompter = scriptedPrompter([PASSPHRASE, PASSPHRASE]);
    const deps = { env: { AA_PASSPHRASE_FILE: "" }, prompter, warn: () => undefined };
    expect(await readPassphrase(deps, "new")).toEqual({ ok: true, value: PASSPHRASE });
    expect(prompter.asked).toEqual([
      "New passphrase (at least 12 characters)",
      "The same passphrase again",
    ]);
    const mismatch = await read(undefined, [PASSPHRASE, `${PASSPHRASE}!`]);
    expect(!mismatch.result.ok && mismatch.result.error.message).toBe(
      "The two passphrases do not match",
    );
  });

  test("an unlock asks once, and with no terminal says to give one", async () => {
    const prompter = scriptedPrompter([PASSPHRASE]);
    const deps = { env: {}, prompter, warn: () => undefined };
    expect(await readPassphrase(deps, "unlock")).toEqual({ ok: true, value: PASSPHRASE });
    expect(prompter.asked).toEqual(["Passphrase"]);
    const { result } = await read(undefined);
    expect(!result.ok && result.error.code).toBe("USER_INVALID_ARGUMENT");
  });
});

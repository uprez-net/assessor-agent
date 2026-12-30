import { describe, expect, test } from "bun:test";
import { mkdir, writeFile } from "node:fs/promises";
import { join } from "node:path";
import { rawSql } from "@aa/audit/testing";
import { aaError, DestroyReport, err, type KeyStorePort, UnlockReport } from "@aa/core";
import { auditKeyPinEntryName, kekEntryName } from "@aa/crypto";
import { readDestructionRecord } from "@aa/store";
import {
  engagementFolders,
  jsonErrorCode,
  newWorld,
  PASSPHRASE,
  scriptedPrompter,
} from "./engagement-support.ts";

/** A new engagement, and `aa destroy --json` on it with extra arguments. */
async function created() {
  const world = await newWorld();
  const report = await world.init();
  const id = report.engagementId;
  const destroy = (args: readonly string[] = ["--yes"], overrides = {}) =>
    world.run(["destroy", "--engagement", id, "--json", ...args], overrides);
  const stillThere = async () => {
    expect(await engagementFolders(world.dataRoot)).toEqual([id]);
    expect(await readDestructionRecord(world.dataRoot, id)).toEqual({ ok: true, value: null });
    const unlocked = await world.run(["unlock", "--engagement", id, "--json"]);
    expect(UnlockReport.parse(JSON.parse(unlocked.stdout)).via).toBe("keychain");
  };
  return { world, report, id, destroy, stillThere };
}

describe("aa destroy (SR-13)", () => {
  test("the keychain alone is not enough: with no passphrase source nothing is erased", async () => {
    const { destroy, stillThere } = await created();
    const result = await destroy(["--yes"], { env: {} });
    expect(result.code).toBe(1);
    expect(jsonErrorCode(result)).toBe("USER_INVALID_ARGUMENT");
    await stillThere();
  });

  test("a wrong passphrase is refused and nothing is erased", async () => {
    const { world, destroy, stillThere } = await created();
    const wrong = { AA_PASSPHRASE_FILE: join(world.dataRoot, "wrong") };
    await writeFile(wrong.AA_PASSPHRASE_FILE, `${PASSPHRASE}!`, { mode: 0o600 });
    const result = await destroy(["--yes"], { env: wrong });
    expect(result.code).toBe(2);
    await stillThere();
  });

  test("without --yes it needs the id typed back at a terminal", async () => {
    const { id, destroy, stillThere, world } = await created();
    const headless = await destroy([]);
    expect(headless.code).toBe(1);
    expect(headless.stdout).toContain("pass --yes when there is no terminal");
    const mistyped = await destroy([], { prompter: scriptedPrompter([`${id}x`]) });
    expect(mistyped.stdout).toContain("the id typed did not match");
    await stillThere();
    const prompter = scriptedPrompter([` ${id} `, PASSPHRASE]);
    const confirmed = await destroy([], { prompter, env: {} });
    expect(confirmed.code).toBe(0);
    expect(prompter.asked).toEqual([
      `This erases engagement ${id} for good. Type its id to confirm`,
      "Passphrase",
    ]);
    expect(await engagementFolders(world.dataRoot)).toEqual([]);
  });

  test("the recovery code can destroy in place of the passphrase", async () => {
    const { report, destroy, world } = await created();
    const prompter = scriptedPrompter([report.recoveryCode ?? ""]);
    const result = await destroy(["--yes", "--recovery"], { prompter, env: {} });
    expect(result.code).toBe(0);
    expect(result.stderr).not.toContain("aa: warning: the audit log");
    expect(prompter.asked).toEqual(["Recovery code"]);
    expect(await engagementFolders(world.dataRoot)).toEqual([]);
  });

  test("a key that cannot be erased stops it: the record is withdrawn and nothing is lost", async () => {
    const { world, destroy, stillThere } = await created();
    const failing: KeyStorePort = {
      ...world.keyStore,
      delete: () => Promise.resolve(err(aaError("INTERNAL_UNEXPECTED", "synthetic failure"))),
    };
    const result = await destroy(["--yes"], { keyStore: failing });
    expect(result.code).toBe(3);
    await stillThere();
  });

  test("the record is kept before the KEK is erased, and the KEK before any file", async () => {
    const { world, report, id, destroy } = await created();
    const seen: { record: boolean; manifest: boolean; database: boolean }[] = [];
    const watching: KeyStorePort = {
      ...world.keyStore,
      delete: async (name) => {
        if (name === kekEntryName(id)) {
          const record = await readDestructionRecord(world.dataRoot, id);
          seen.push({
            record: record.ok && record.value !== null,
            manifest: await Bun.file(join(report.path, "engagement.toml")).exists(),
            database: await Bun.file(join(report.path, "db.sqlite")).exists(),
          });
        }
        return world.keyStore.delete(name);
      },
    };
    expect((await destroy(["--yes"], { keyStore: watching })).code).toBe(0);
    expect(seen).toEqual([{ record: true, manifest: true, database: true }]);
  });

  test("files left by an earlier destroy are removed by running it again", async () => {
    const { world, report, id, destroy } = await created();
    const first = DestroyReport.parse(JSON.parse((await destroy()).stdout));
    // As if the folder had come back after the keys, and the pin, were erased.
    const leftover = join(world.dataRoot, "engagements", id);
    await mkdir(join(leftover, "audit"), { recursive: true });
    await writeFile(join(leftover, "db.sqlite"), "ciphertext");
    // The pin is gone with the rest, so the kept record is checked against the key init printed.
    const noKey = await destroy(["--yes"], { env: {} });
    expect(noKey.stdout).toContain("pass --public-key with the key aa init printed");
    expect(await engagementFolders(world.dataRoot)).toEqual([id]);
    const publicKey = ["--public-key", report.auditPublicKey];
    const again = await destroy(["--yes", ...publicKey], { env: {} });
    expect(again.code).toBe(0);
    // The re-run cannot know which connectors' keys the first run removed.
    const finished = { ...first, connectorsUnsure: true };
    expect(DestroyReport.parse(JSON.parse(again.stdout))).toEqual(finished);
    expect(await engagementFolders(world.dataRoot)).toEqual([]);
    expect(await world.keyStore.get(kekEntryName(id))).toEqual({ ok: true, value: null });
    expect(await world.keyStore.get(auditKeyPinEntryName(id))).toEqual({ ok: true, value: null });
  });

  test("a malformed record from an earlier destroy is not trusted", async () => {
    const { world, report, id, destroy } = await created();
    const { recordPath } = DestroyReport.parse(JSON.parse((await destroy()).stdout));
    await writeFile(recordPath, "{}");
    await mkdir(join(world.dataRoot, "engagements", id), { recursive: true });
    const again = await destroy(["--yes", "--public-key", report.auditPublicKey]);
    expect(jsonErrorCode(again)).toBe("SECURITY_TAMPER_DETECTED");
  });

  test("a tampered audit log is destroyed all the same, the record says so, and stderr warns", async () => {
    const { report, destroy } = await created();
    rawSql(
      join(report.path, "db.sqlite"),
      ["DROP TRIGGER audit_log_no_update"],
      ["UPDATE audit_log SET payload = randomblob(length(payload)) WHERE seq = 1"],
    );
    const result = await destroy();
    expect(result.code).toBe(0);
    const { record } = DestroyReport.parse(JSON.parse(result.stdout));
    expect(record).toMatchObject({ auditStatus: "tampered", auditEntries: 2 });
    expect(result.stderr).toContain("aa: warning: the audit log was tampered");
  });
});

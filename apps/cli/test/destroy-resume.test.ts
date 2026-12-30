import { afterEach, describe, expect, mock, spyOn, test } from "bun:test";
import * as fsp from "node:fs/promises";
import { join } from "node:path";
import {
  aaError,
  Connector,
  DestroyReport,
  err,
  type KeyStorePort,
  memoryKeyStore,
  UnlockReport,
} from "@aa/core";
import { auditKeyPinEntryName, connectorKeyEntryName, kekEntryName } from "@aa/crypto";
import {
  created,
  failing,
  SET_ASIDE,
  stoppedAfterOverwrite,
  UNFINISHED,
} from "./destroy-support.ts";
import { engagementFolders, jsonErrorCode } from "./engagement-support.ts";

/**
 * `aa destroy` past its point of no return (review of #108, B1): setting `engagement.toml` aside.
 * Before it, a failure withdraws the record and the manifest is untouched; after it, the record
 * is never withdrawn, and a re-run finishes from what is left, checking the kept record first.
 */

afterEach(() => {
  mock.restore();
});

describe("aa destroy past its point of no return", () => {
  test("an unlink that fails after the overwrite keeps the record, and a re-run finishes", async () => {
    const engagement = await created();
    const { report, destroy, record, gone, manifest } = engagement;
    const stopped = await stoppedAfterOverwrite(engagement);
    expect(stopped.code).toBe(3);
    expect(stopped.stdout).toContain(UNFINISHED);
    const kept = await record();
    if (kept === null) throw new Error("no valid record was kept");
    const setAside = await Bun.file(join(report.path, SET_ASIDE)).bytes();
    expect(setAside.length).toBeGreaterThan(0);
    expect(setAside.every((byte) => byte === 0)).toBe(true);
    expect(await Bun.file(manifest).exists()).toBe(false);
    // No passphrase is needed to finish: the keys are already erased.
    const again = await destroy({ env: {} });
    expect(again.code).toBe(0);
    expect(DestroyReport.parse(JSON.parse(again.stdout)).record).toEqual(kept);
    await gone();
  });

  test("a manifest zeroed in place by a crash before its unlink is finished by a re-run", async () => {
    const engagement = await created();
    const { report, destroy, record, manifest, gone } = engagement;
    await stoppedAfterOverwrite(engagement);
    const kept = await record();
    if (kept === null) throw new Error("no valid record was kept");
    // The layout of a crash between the zero-fill and the unlink, with no set-aside step.
    await fsp.rename(join(report.path, SET_ASIDE), manifest);
    const again = await destroy({ env: {} });
    expect(again.code).toBe(0);
    expect(DestroyReport.parse(JSON.parse(again.stdout)).record).toEqual(kept);
    await gone();
  });

  test("a broken manifest with no record kept is still refused, and nothing is removed", async () => {
    const { world, id, destroy, manifest } = await created();
    await Bun.write(manifest, new Uint8Array(64));
    const result = await destroy({ env: {} });
    expect(jsonErrorCode(result)).toBe("SECURITY_REFUSED");
    expect(await engagementFolders(world.dataRoot)).toEqual([id]);
  });

  test("a KEK already deleted from the keychain does not stop it", async () => {
    const { world, id, destroy, gone } = await created();
    expect(await world.keyStore.delete(kekEntryName(id))).toEqual({ ok: true, value: true });
    expect((await destroy()).code).toBe(0);
    await gone();
  });

  test("a manifest that cannot be set aside withdraws the record; the passphrase still unlocks", async () => {
    const { world, id, destroy, manifest, record } = await created();
    const before = await Bun.file(manifest).text();
    const realRename = fsp.rename;
    spyOn(fsp, "rename").mockImplementation((from, to) =>
      String(to).endsWith(SET_ASIDE) ? failing("EPERM") : realRename(from, to),
    );
    const result = await destroy();
    mock.restore();
    expect(result.code).toBe(3);
    expect(result.stdout).toContain("Not destroyed: engagement.toml could not be set aside");
    expect(await record()).toBeNull();
    expect(await Bun.file(manifest).text()).toBe(before);
    const unlocked = await world.run(["unlock", "--engagement", id, "--json"]);
    expect(UnlockReport.parse(JSON.parse(unlocked.stdout)).via).toBe("passphrase");
  });

  test("a pin that cannot be deleted is reported, and a re-run deletes it", async () => {
    const { world, id, destroy, gone } = await created();
    const pinStuck: KeyStorePort = {
      ...world.keyStore,
      delete: (name) =>
        name === auditKeyPinEntryName(id)
          ? Promise.resolve(err(aaError("INTERNAL_UNEXPECTED", "synthetic failure")))
          : world.keyStore.delete(name),
    };
    const stopped = await destroy({ keyStore: pinStuck });
    expect(stopped.code).toBe(3);
    expect(stopped.stdout).toContain(UNFINISHED);
    expect(await engagementFolders(world.dataRoot)).toEqual([]);
    expect((await destroy({ env: {} })).code).toBe(0);
    await gone();
  });

  test("every connector's key goes too, and a re-run deletes one that was stuck", async () => {
    const { world, id, destroy, gone } = await created();
    const names = Connector.options.map((connector) => connectorKeyEntryName(id, connector));
    for (const name of names) await world.keyStore.set(name, "PLANTED-key");
    const stuck: KeyStorePort = {
      ...world.keyStore,
      delete: (name) =>
        name === names.at(-1)
          ? Promise.resolve(err(aaError("INTERNAL_UNEXPECTED", "synthetic failure")))
          : world.keyStore.delete(name),
    };
    const stopped = await destroy({ keyStore: stuck });
    expect(stopped.code).toBe(3);
    expect(stopped.stdout).toContain(UNFINISHED);
    const again = DestroyReport.parse(JSON.parse((await destroy({ env: {} })).stdout));
    expect(again).toMatchObject({ connectorKeysRemoved: ["azure"], connectorsUnsure: true });
    for (const name of names) {
      expect(await world.keyStore.get(name)).toEqual({ ok: true, value: null });
    }
    await gone();
  });

  test("a folder that cannot be removed does not keep a connector's key", async () => {
    const engagement = await created();
    const { world, id } = engagement;
    const name = connectorKeyEntryName(id, "github");
    await world.keyStore.set(name, "PLANTED-key");
    expect((await stoppedAfterOverwrite(engagement)).code).toBe(3);
    expect(await world.keyStore.get(name)).toEqual({ ok: true, value: null });
  });

  test("a re-run tries the connectors' keys even when the KEK's delete fails or one throws", async () => {
    const engagement = await created();
    const { world, id, destroy } = engagement;
    await stoppedAfterOverwrite(engagement);
    const name = connectorKeyEntryName(id, "vercel");
    await world.keyStore.set(name, "PLANTED-key");
    const faulty: KeyStorePort = {
      ...world.keyStore,
      delete: (entry) => {
        if (entry === kekEntryName(id)) {
          return Promise.resolve(err(aaError("INTERNAL_UNEXPECTED", "synthetic failure")));
        }
        return entry === connectorKeyEntryName(id, "github")
          ? Promise.reject(new Error("synthetic throw"))
          : world.keyStore.delete(entry);
      },
    };
    const stopped = await destroy({ env: {}, keyStore: faulty });
    expect(stopped.stdout).toContain(UNFINISHED);
    expect(await world.keyStore.get(name)).toEqual({ ok: true, value: null });
  });

  test("it names the keys it removed, and says when the keychain could not be reached", async () => {
    const asText = async (keyStore?: KeyStorePort) => {
      const { world, id } = await created();
      await world.keyStore.set(connectorKeyEntryName(id, "github"), "PLANTED-key");
      const args = ["destroy", "--engagement", id, "--yes"];
      const run = await world.run(args, keyStore === undefined ? {} : { keyStore });
      expect(run.code).toBe(0);
      return run.stdout;
    };
    const removed = await asText();
    expect(removed).toContain("the keys for github");
    expect(removed).toContain("revoke it there too");
    expect(removed).not.toContain("could not tell");
    const locked = await asText(memoryKeyStore({ available: false }));
    expect(locked).toContain("could not tell whether every connector's key is gone");
  });

  test("a re-run checks the kept record against the pinned key or --public-key", async () => {
    for (const keychain of [true, false]) {
      const engagement = await created({ keychain });
      await stoppedAfterOverwrite(engagement);
      // Another engagement's record, signed with its own key: valid, but not this one's.
      const other = await engagement.world.init();
      const otherRun = await engagement.world.run([
        "destroy",
        "--engagement",
        other.engagementId,
        "--yes",
        "--json",
      ]);
      const { recordPath } = DestroyReport.parse(JSON.parse(otherRun.stdout));
      expect(await engagement.record()).not.toBeNull();
      await Bun.write(engagement.recordFile, await Bun.file(recordPath).text());
      // Headless, nothing is pinned: the key aa init printed is what the record is checked against.
      const args = keychain ? [] : engagement.publicKeyArgs;
      const again = await engagement.destroy({ env: {} }, args);
      expect(jsonErrorCode(again)).toBe("SECURITY_TAMPER_DETECTED");
      expect(again.stdout).toContain("signed with a key other than the one given");
      expect(await engagementFolders(engagement.world.dataRoot)).toEqual([engagement.id]);
    }
  });
});

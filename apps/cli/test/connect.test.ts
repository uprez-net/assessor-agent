import { expect, test } from "bun:test";
import { aaError, EngagementId, err, keychainUnavailable, memoryKeyStore, ok } from "@aa/core";
import { connectorKeyEntryName } from "@aa/crypto";
import { connect } from "#src/connectors/connect.ts";
import type { OpenEngagement } from "#src/engagement/session.ts";
import type { CommandDeps } from "#src/program.ts";
import { GITHUB_KEY } from "./connector-support.ts";

/** An engagement whose audit log cannot be written, connected before with `connected`. */
const openedWith = (connected: ReadonlyMap<string, unknown>) =>
  ({
    manifest: { id: EngagementId.generate(), classification: "NC" },
    log: {
      connectors: { connected, partial: new Map() },
      append: async () => err(aaError("INTERNAL_IO", "synthetic append failure")),
    },
  }) as unknown as OpenEngagement;
const OPENED = openedWith(new Map());

/** Connects with a key, pasted or in a variable, while the audit log cannot be written. */
async function connectUnrecorded(
  keyStore: ReturnType<typeof memoryKeyStore>,
  opened = OPENED,
  from: "keychain" | "env" = "keychain",
) {
  const prompter = {
    confirm: async () => ok(true),
    select: async () => ok(from),
    text: async () => ok("GH_SYNTHETIC"),
    password: async () => ok(GITHUB_KEY),
  };
  const deps = { prompter, keyStore, env: { GH_SYNTHETIC: GITHUB_KEY } };
  const result = await connect(opened, deps as unknown as CommandDeps, {
    connector: "github",
    host: "api.github.com",
    proxy: undefined,
    keyHelp: "synthetic",
    accountOf: async () => ok("synthetic-user"),
  });
  if (result.ok) throw new Error("expected an error");
  return result.error;
}

test("a connection that could not be recorded leaves no key, or says that it did", async () => {
  const kept = memoryKeyStore();
  expect((await connectUnrecorded(kept)).message).toBe("synthetic append failure");
  expect(await kept.get(connectorKeyEntryName(OPENED.manifest.id, "github"))).toEqual(ok(null));

  const locked = { ...memoryKeyStore(), delete: async () => err(keychainUnavailable()) };
  expect((await connectUnrecorded(locked)).message).toContain("Revoke the key with the provider");
});

test.each(["keychain", "env"] as const)(
  "a new key from the %s that could not be recorded leaves the one before it in place",
  async (from) => {
    const opened = openedWith(new Map([["github", { key: { from: "keychain" } }]]));
    const entry = connectorKeyEntryName(opened.manifest.id, "github");
    const kept = memoryKeyStore();
    await kept.set(entry, "github_pat_SYNTHETICBEFORE");
    const failed = await connectUnrecorded(kept, opened, from);
    expect(failed.message).toBe("synthetic append failure");
    expect(await kept.get(entry)).toEqual(ok("github_pat_SYNTHETICBEFORE"));

    let sets = 0;
    const failing = {
      ...kept,
      set: async (...args: Parameters<typeof kept.set>) => {
        sets += 1;
        const restoring = args[1] === "github_pat_SYNTHETICBEFORE";
        return restoring ? err(keychainUnavailable()) : kept.set(...args);
      },
    };
    const lost = await connectUnrecorded(failing, opened, from);
    expect(sets).toBe(from === "env" ? 1 : 2);
    expect(lost.code).toBe("INTERNAL_IO");
    expect(lost.message).toContain("could not be put back");
  },
);

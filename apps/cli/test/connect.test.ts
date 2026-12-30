import { expect, test } from "bun:test";
import { aaError, EngagementId, err, keychainUnavailable, memoryKeyStore, ok } from "@aa/core";
import { connectorKeyEntryName } from "@aa/crypto";
import { connect } from "#src/connectors/connect.ts";
import type { OpenEngagement } from "#src/engagement/session.ts";
import type { CommandDeps } from "#src/program.ts";
import { GITHUB_KEY } from "./connector-support.ts";

const OPENED = {
  manifest: { id: EngagementId.generate(), classification: "NC" },
  log: {
    connectors: { connected: new Map(), partial: new Map() },
    append: async () => err(aaError("INTERNAL_IO", "synthetic append failure")),
  },
} as unknown as OpenEngagement;

/** Connects with a pasted key while the audit log cannot be written. */
async function connectUnrecorded(keyStore: ReturnType<typeof memoryKeyStore>) {
  const prompter = {
    confirm: async () => ok(true),
    select: async () => ok("keychain"),
    password: async () => ok(GITHUB_KEY),
  };
  const result = await connect(OPENED, { prompter, keyStore } as unknown as CommandDeps, {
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

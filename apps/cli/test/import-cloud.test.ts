import { afterEach, beforeEach, describe, expect, setDefaultTimeout, test } from "bun:test";
import { rm } from "node:fs/promises";
import { type AaErrorCode, aaError, type EngagementId, err, ok, type Result } from "@aa/core";
import { connectorKeyEntryName } from "@aa/crypto";
import type { CloudConnector, CloudRead, CloudReader, CloudScope, TimeRange } from "@aa/llm";
import { type MockModelServer, mockModelServer } from "@aa/llm/testing";
import { unwrap } from "@aa/store/testing";
import type { ProgramDeps } from "#src/program.ts";
import { auditTrail, newWorld, type World } from "./engagement-support.ts";
import { storedEvidence } from "./ingest-support.ts";
import { type Assessor, drivenTerminal, opened } from "./tui-support.ts";

setDefaultTimeout(60_000);

/** Synthetic: no real key (guardrail 10). */
const KEY = "AKIASYNTHETIC0123456:SYNTHETIC/secret+0123456789";
const LEAKED = `ghp_${"P".repeat(36)}`;
const SOURCE = "aws/000000000000/ap-southeast-2";
const read = (path: string, title: string, more: Partial<CloudRead> = {}): CloudRead => ({
  path,
  title,
  category: "identity",
  call: "ListUsers",
  fields: ["name"],
  ...more,
});
const READS = [
  read("identity/users.txt", "Users"),
  read("identity/roles.txt", "Roles"),
  read("logging/changes.txt", "Changes", { category: "logging", ranged: true }),
];
/** A log of what an application did, which can hold personal data (decision 0016). */
const RUNTIME = read("logging/runtime.txt", "Runtime logs", {
  category: "logging",
  ranged: true,
  ownSwitch: "runtimeLogs",
});

let server: MockModelServer;
let world: World;
let id: EngagementId;
let texts: Record<string, string | AaErrorCode>;
let calls: string[];
let ranges: TimeRange[];
let accounts: Result<string>[];
let scopes: CloudScope[];
let scopesCut: boolean;
beforeEach(async () => {
  server = mockModelServer();
  world = await newWorld();
  id = (await world.init("--endpoint", server.baseUrl)).engagementId;
  texts = {
    "identity/users.txt": "name: ana",
    "identity/roles.txt": "name: reader",
    "logging/changes.txt": `event: PutKey ${LEAKED}`,
    "logging/runtime.txt": `message: signed in with ${LEAKED}`,
  };
  calls = [];
  ranges = [];
  accounts = [];
  scopesCut = false;
  scopes = [{ label: "Sydney (ap-southeast-2)", source: SOURCE, values: {} }];
});
afterEach(async () => {
  server.stop();
  await rm(world.dataRoot, { recursive: true, force: true });
});

const cloud = (connector: CloudConnector): CloudReader => ({
  reads: [...READS, RUNTIME],
  account: async () => {
    calls.push(`${connector} account`);
    return accounts.shift() ?? ok("000000000000");
  },
  scopes: async () => ok({ scopes, cut: scopesCut }),
  document: async ({ path }, _, range) => {
    calls.push(path);
    ranges.push(range);
    const text = texts[path] ?? "USER_NOT_FOUND";
    if (/^[A-Z_]+$/.test(text)) return err(aaError(text as AaErrorCode, "synthetic"));
    return ok({ bytes: new TextEncoder().encode(text), cut: path === "identity/roles.txt" });
  },
});

async function inApp(
  drive: (a: Assessor) => Promise<void>,
  overrides: Partial<ProgramDeps> = {},
): Promise<string> {
  let transcript = "";
  const terminal = drivenTerminal(async (a) => {
    await opened(a);
    await drive(a);
    await a.idle();
    transcript = a.transcript();
    a.controller.quit();
  });
  const deps = { appTerminal: terminal, cloud, ...overrides };
  await world.run(["tui", "--engagement", id], deps);
  expect(terminal.failure()).toBeUndefined();
  return transcript;
}

async function connect(a: Assessor, key = KEY) {
  a.controller.invoke("import", { provider: "aws" });
  await a.choose("Connect this engagement to AWS", true);
  await a.choose("authorised for P information", true);
  await a.choose("Where is the AWS key", "keychain");
  await a.choose("AWS key", key);
}
const ALL = { identity: true, logging: true, days: "7" };
async function choose(a: Assessor, value: Record<string, string | boolean> = ALL) {
  await a.choose("Which Region", SOURCE);
  return a.answer("What to read from Sydney", { ok: true, value });
}

describe("importing from a cloud provider", () => {
  test.each([
    [true, "The list is not complete"],
    [false, "before it starts."],
  ])("a list of Regions cut short (%p) is said where one is picked", async (cut, ending) => {
    scopesCut = cut;
    await inApp(async (a) => {
      await connect(a);
      const dialog = await a.answer("Which Region", { ok: false });
      const message = "message" in dialog ? (dialog.message ?? "") : "";
      expect(message).toContain(ending);
      expect(message.includes("not complete")).toBe(cut);
    });
  });

  test("shows everything it will read by category, then stores each as a document", async () => {
    const said = await inApp(async (a) => {
      await connect(a);
      const dialog = await choose(a);
      if (dialog.kind !== "form") throw new Error("expected a form");
      expect(dialog.fields).toMatchObject([
        { kind: "toggle", label: "Who has access (2 documents)", items: ["Users", "Roles"] },
        { kind: "toggle", label: "Logs and log settings (1 document)", items: ["Changes"] },
        { kind: "toggle", name: "runtimeLogs", label: "Runtime logs", initial: false },
        { kind: "select", label: "Logs from", initial: "30" },
      ]);
      expect(dialog.message).toContain("Not read: other Regions");
    });
    expect(calls).not.toContain("logging/runtime.txt");
    expect(said).toContain(`Imported from AWS: ${SOURCE} at 20`);
    expect(said).toContain("1 value that looks like a secret was masked");
    expect(unwrap(await world.keyStore.get(connectorKeyEntryName(id, "aws")))).toBe(KEY);

    const files = await storedEvidence(world, id);
    const paths = files.map(({ path }) => path);
    expect(paths.slice(0, 3)).toEqual(READS.map(({ path }) => `${SOURCE}/${path}`));
    expect(paths[3]).toStartWith(`${SOURCE}/collection record `);
    const text = JSON.stringify(files);
    expect(text).not.toContain(LEAKED);
    expect(text).toContain("Read as: 000000000000");
    expect(text).toContain("Roles; cut off, the provider has more");
    const [range] = ranges;
    expect(range?.to.since(range.from).total("hours")).toBe(7 * 24);

    const trail = JSON.stringify(await auditTrail(world, id));
    expect(trail).toContain('"connector":"aws"');
    expect(trail).not.toContain("SYNTHETIC/secret");
  });

  test("only what is chosen is read, and choosing nothing is asked again", async () => {
    await inApp(async (a) => {
      await connect(a);
      await choose(a, { identity: false, logging: false, days: "7" });
      const again = await a.answer("What to read from Sydney", {
        ok: true,
        value: { identity: false, logging: true, days: "84" },
      });
      if (again.kind !== "form") throw new Error("expected a form");
      expect(again.message).toStartWith("Choose at least one");
      expect(again.fields[3]).toMatchObject({ initial: "7" });
    });
    expect(calls).toEqual(["aws account", "logging/changes.txt"]);
  });

  test("a log that can hold personal data is read only when its own switch is on", async () => {
    const said = await inApp(async (a) => {
      await connect(a);
      await choose(a, { identity: false, logging: false, runtimeLogs: true, days: "7" });
    });
    expect(calls).toEqual(["aws account", "logging/runtime.txt"]);
    expect(said).toContain("1 value that looks like a secret was masked");
    const files = await storedEvidence(world, id);
    expect(files.map(({ path }) => path)).toContain(`${SOURCE}/logging/runtime.txt`);
    expect(JSON.stringify(files)).not.toContain(LEAKED);
  });

  test("a document the key may not read is left out, and the rest are kept", async () => {
    texts["identity/users.txt"] = "USER_ACCESS_REFUSED";
    texts["identity/roles.txt"] = "INTERNAL_CONNECTOR_FAILED";
    const said = await inApp(async (a) => {
      await connect(a);
      await choose(a);
    });
    expect(said).toContain("Documents marked no_access were left out");
    const paths = (await storedEvidence(world, id)).map(({ path }) => path);
    expect(paths).toContain(`${SOURCE}/logging/changes.txt`);
    expect(paths).not.toContain(`${SOURCE}/identity/users.txt`);
    expect(paths).not.toContain(`${SOURCE}/identity/roles.txt`);
    // The record says why each was left out, in the connector's own words.
    const record = JSON.stringify(await storedEvidence(world, id));
    expect(record).toContain("Users; left out: synthetic");
    expect(record).toContain("Roles; left out: synthetic");
    // The provider was asked whether it still answers at all.
    expect(calls.filter((call) => call === "aws account")).toHaveLength(2);
  });

  test("one service that is limiting requests does not stop the rest", async () => {
    texts["identity/users.txt"] = "INTERNAL_CONNECTOR_LIMITED";
    const said = await inApp(async (a) => {
      await connect(a);
      await choose(a);
    });
    expect(said).toContain("Documents marked rate_limited were left out");
    expect(calls).toContain("logging/changes.txt");
  });

  test("past the length of a list, a project is found by its id", async () => {
    scopes = Array.from({ length: 2_500 }, (_, n) => ({
      label: `Synthetic ${n}`,
      source: `google-cloud/p-${n}`,
      values: {},
    }));
    await inApp(async (a) => {
      await connect(a);
      const list = await a.choose("Which Region", "p-2400");
      expect(list.kind === "select" && list.choices).toHaveLength(500);
      await a.answer("What to read from Synthetic 2400", { ok: false });
    });
  });

  test("a provider that goes away ends the import, which stays marked partial", async () => {
    texts["identity/roles.txt"] = "INTERNAL_CONNECTOR_FAILED";
    accounts = [ok("000000000000"), err(aaError("INTERNAL_CONNECTOR_FAILED", "AWS is away"))];
    const said = await inApp(async (a) => {
      await connect(a);
      await choose(a);
    });
    expect(said).toContain("AWS is away. What was read is kept and marked partial");
    expect(calls).not.toContain("logging/changes.txt");
  });

  test("a key in the wrong form is refused before anything is asked", async () => {
    const said = await inApp((a) => connect(a, "not-a-key"));
    expect(said).toContain("Give the AWS key as ID:SECRET");
    expect(calls).toEqual([]);
    expect(unwrap(await world.keyStore.get(connectorKeyEntryName(id, "aws")))).toBeNull();
  });

  test("a key file held in a variable is read in the form it has there", async () => {
    const file = {
      client_email: "reader@synthetic.iam.gserviceaccount.com",
      private_key_id: "k",
      private_key: "-----BEGIN PRIVATE KEY-----\nQUJD\n-----END PRIVATE KEY-----\n",
    };
    const env = { SYNTHETIC_KEY: JSON.stringify(file, null, 2) };
    await inApp(
      async (a) => {
        a.controller.invoke("import", { provider: "google-cloud" });
        await a.choose("Connect this engagement to Google Cloud", true);
        await a.choose("authorised for P information", true);
        await a.choose("Where is the Google Cloud key", "env");
        await a.choose("Name of the environment variable", "SYNTHETIC_KEY");
        await a.choose("Which project", SOURCE);
        await a.answer("What to read from", { ok: false });
      },
      { env },
    );
    expect(calls).toEqual(["google-cloud account"]);
    expect(unwrap(await world.keyStore.get(connectorKeyEntryName(id, "google-cloud")))).toBeNull();
  });
});

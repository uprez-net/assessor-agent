import { afterEach, beforeEach, describe, expect, setDefaultTimeout, test } from "bun:test";
import { rm } from "node:fs/promises";
import { type EngagementId, err, keychainUnavailable, REDACTED } from "@aa/core";
import { connectorKeyEntryName } from "@aa/crypto";
import { type MockModelServer, mockModelServer } from "@aa/llm/testing";
import { unwrap } from "@aa/store/testing";
import type { ProgramDeps } from "#src/program.ts";
import {
  COMMIT,
  type FakeGithub,
  fakeGithub,
  GITHUB_KEY,
  REPOSITORY,
} from "./connector-support.ts";
import { auditTrail, newWorld, type World } from "./engagement-support.ts";
import { storedEvidence } from "./ingest-support.ts";
import { type Assessor, drivenTerminal, opened } from "./tui-support.ts";

setDefaultTimeout(60_000);

/** Synthetic: no real key (guardrail 10). */
const LEAKED = `ghp_${"P".repeat(36)}`;
const DOCUMENTS = {
  "README.md": "# Synthetic widgets\nHow it runs.",
  "docs/backup.md": `# Backup\nToken ${LEAKED}\nBackups run nightly.`,
  "docs/access.md": "# Access\nAccess is reviewed yearly.",
  "src/index.ts": "export const x = 1;",
  "infra/notes.txt": "Synthetic notes",
};

let server: MockModelServer;
let world: World;
let id: EngagementId;
let fake: FakeGithub;
beforeEach(async () => {
  server = mockModelServer();
  world = await newWorld();
  id = (await world.init("--endpoint", server.baseUrl)).engagementId;
  fake = fakeGithub(DOCUMENTS);
});
afterEach(async () => {
  server.stop();
  await rm(world.dataRoot, { recursive: true, force: true });
});

/** Runs the terminal app with the fake GitHub, and plays `drive` in it. */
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
  await world.run(["tui", "--engagement", id], {
    appTerminal: terminal,
    github: fake.github,
    ...overrides,
  });
  expect(terminal.failure()).toBeUndefined();
  return transcript;
}

const start = (a: Assessor) => a.controller.invoke("import", { provider: "github" });
async function connect(a: Assessor, key = GITHUB_KEY): Promise<void> {
  await a.choose("Connect this engagement to GitHub", true);
  await a.choose("authorised for P information", true);
  await a.choose("Where is the GitHub key", "keychain");
  await a.choose("GitHub key", key);
}
const DOCS_ONLY = { folder0: false, folder1: true, otherPaths: "infra/notes.txt" };
async function chooseDocuments(a: Assessor, values: Record<string, string | boolean> = DOCS_ONLY) {
  await a.choose("Which repository", REPOSITORY);
  return a.answer("Documents in", { ok: true, value: values });
}
const connectorActions = async () =>
  (await auditTrail(world, id))
    .map(({ action }) => action)
    .filter((name) => name.startsWith("connector"));
const storedKey = async () => unwrap(await world.keyStore.get(connectorKeyEntryName(id, "github")));

describe("importing from GitHub", () => {
  test("connects, shows the documents, and stores what was chosen with a record", async () => {
    const said = await inApp(async (a) => {
      start(a);
      await connect(a);
      const dialog = await chooseDocuments(a);
      if (dialog.kind !== "form") throw new Error("expected a form");
      expect(dialog.fields.map(({ label }) => label)).toEqual([
        "Top folder (1 document)",
        "docs/ (2 documents)",
        "Security profile of the code (1 document)",
        "Other documents, separated by commas",
      ]);
      // Every file a switch stands for is named, not only counted.
      expect(dialog.fields[1]).toMatchObject({ items: ["docs/access.md", "docs/backup.md"] });
      expect(dialog.message).toContain("3 of 5 files look like documents");
    });
    expect(said).toContain(`Imported from GitHub: github.com/${REPOSITORY}`);
    expect(said).toContain("1 value that looks like a secret was masked");
    expect(await storedKey()).toBe(GITHUB_KEY);

    const files = await storedEvidence(world, id);
    const folder = `github.com/${REPOSITORY}`;
    const paths = files.map(({ path }) => path);
    expect(paths.slice(0, 3)).toEqual([
      `${folder}/docs/access.md`,
      `${folder}/docs/backup.md`,
      `${folder}/infra/notes.txt`,
    ]);
    expect(paths[3]).toStartWith(`${folder}/collection record `);
    expect(paths).toHaveLength(4);
    const text = JSON.stringify(files);
    expect(text).toContain(REDACTED);
    expect(text).not.toContain(LEAKED);
    expect(text).toContain(COMMIT);
    // The code was listed by name to find the documents, and never read.
    expect(fake.calls).not.toContain("document src/index.ts");

    const trail = await auditTrail(world, id);
    const names = trail.map(({ action }) => action);
    expect(await connectorActions()).toEqual([
      "connector.connected",
      "connector.collection_started",
      "connector.collection_finished",
    ]);
    expect(names.indexOf("connector.collection_started")).toBeLessThan(
      names.indexOf("evidence.ingested"),
    );
    expect(JSON.stringify(trail)).not.toContain(GITHUB_KEY);
  });

  test("a second import asks only that the network is authorised, and skips what is stored", async () => {
    await inApp(async (a) => {
      start(a);
      await connect(a);
      await chooseDocuments(a);
    });
    const said = await inApp(async (a) => {
      start(a);
      await a.choose("authorised for P information", true);
      await chooseDocuments(a);
    });
    expect(said).toContain("3 already stored");
    expect(fake.calls.filter((call) => call === "account")).toHaveLength(2);
  });

  test("saying no asks GitHub nothing and keeps nothing", async () => {
    await inApp(async (a) => {
      start(a);
      await a.choose("Connect this engagement to GitHub", false);
      await a.idle();
      start(a);
      await a.choose("Connect this engagement to GitHub", true);
      await a.choose("authorised for P information", false);
    });
    expect(fake.calls).toEqual([]);
    expect(await storedKey()).toBeNull();
    expect(await connectorActions()).toEqual([]);
  });

  test("a key GitHub refuses is never kept, and a saved one can be replaced", async () => {
    fake.revoked.add("github_pat_WRONG");
    const refused = await inApp(async (a) => {
      start(a);
      await connect(a, "github_pat_WRONG");
    });
    expect(refused).toContain("GitHub did not accept the key");
    expect(await storedKey()).toBeNull();

    await inApp(async (a) => {
      start(a);
      await connect(a);
      await a.answer("Which repository", { ok: false });
    });
    fake.revoked.add(GITHUB_KEY);
    await inApp(async (a) => {
      start(a);
      await a.choose("authorised for P information", true);
      await a.choose("The saved GitHub key did not work", true);
      await connect(a, `${GITHUB_KEY}2`);
      await a.answer("Which repository", { ok: false });
    });
    expect(await storedKey()).toBe(`${GITHUB_KEY}2`);
  });

  test("a choice that cannot be taken is asked again, saying why", async () => {
    await inApp(async (a) => {
      start(a);
      await connect(a);
      await chooseDocuments(a, { folder0: false, folder1: false });
      const empty = await a.answer("Documents in", {
        ok: true,
        value: { folder0: true, folder1: false, otherPaths: "gone.md" },
      });
      expect("message" in empty ? empty.message : "").toStartWith("Choose at least one");
      const again = await a.answer("Documents in", { ok: false });
      expect("message" in again ? again.message : "").toStartWith(
        "The repository has no file gone.md.",
      );
      expect(again.kind === "form" && again.fields[0]).toMatchObject({ initial: true });
    });
    expect(await storedEvidence(world, id)).toEqual([]);
  });

  test("an import cut short is said at the next unlock, until it is kept or done again", async () => {
    fake.failing.add("docs/backup.md");
    const cut = await inApp(async (a) => {
      start(a);
      await connect(a);
      await chooseDocuments(a);
    });
    expect(cut).toContain("GitHub could not be reached");
    expect(cut).toContain("marked partial");
    const files = await storedEvidence(world, id);
    expect(files[0]?.path).toEndWith("docs/access.md");
    expect(JSON.stringify(files)).toContain("Complete: no");

    const unlock = await world.run(["unlock", "--engagement", id]);
    expect(unlock.stderr).toContain(
      "An import did not finish: GitHub (github.com/synthetic/widgets)",
    );
    const kept = await inApp(async (a) => {
      a.controller.invoke("connections", {});
      await a.pick("What to change", "Keep an unfinished import as it is");
    });
    expect(kept).toContain("An import did not finish");
    expect((await world.run(["unlock", "--engagement", id])).stderr).toBe("");
  });

  test("a key revoked part way ends the import as unfinished", async () => {
    fake.lastBeforeRevoked.add("docs/access.md");
    const cut = await inApp(async (a) => {
      start(a);
      await connect(a);
      await chooseDocuments(a);
    });
    expect(cut).toContain("GitHub did not accept the key. What was read is kept");
    expect((await world.run(["unlock", "--engagement", id])).stderr).toContain("did not finish");
  });

  test("a key that loses the repository part way ends the import as unfinished", async () => {
    fake.lastBeforeLost.add("docs/access.md");
    const cut = await inApp(async (a) => {
      start(a);
      await connect(a);
      await chooseDocuments(a);
    });
    expect(cut).toContain("GitHub has no such item. What was read is kept");
    expect((await world.run(["unlock", "--engagement", id])).stderr).toContain("did not finish");
  });

  test("one document that is gone is named, and the rest are imported", async () => {
    fake.missing.add("docs/access.md");
    const said = await inApp(async (a) => {
      start(a);
      await connect(a);
      await chooseDocuments(a);
    });
    expect(said).toContain("not stored (unreadable)");
    expect((await world.run(["unlock", "--engagement", id])).stderr).toBe("");
  });

  test("a small import does not clear an unfinished one it does not cover", async () => {
    fake.failing.add("docs/backup.md");
    await inApp(async (a) => {
      start(a);
      await connect(a);
      await chooseDocuments(a);
    });
    fake.failing.clear();
    const again = (values: Record<string, string | boolean>) =>
      inApp(async (a) => {
        start(a);
        await a.choose("authorised for P information", true);
        await chooseDocuments(a, values);
      });
    await again({ folder0: true, folder1: false, otherPaths: "" });
    expect((await world.run(["unlock", "--engagement", id])).stderr).toContain("did not finish");
    await again(DOCS_ONLY);
    expect((await world.run(["unlock", "--engagement", id])).stderr).toBe("");
  });

  test("a document kept in Git LFS is left out and named", async () => {
    fake = fakeGithub({
      "docs/policy.pdf": "version https://git-lfs.github.com/spec/v1\noid sha256:0\nsize 9\n",
    });
    const said = await inApp(async (a) => {
      start(a);
      await connect(a);
      await chooseDocuments(a, { folder0: true, otherPaths: "" });
    });
    expect(said).toContain("not stored (in_git_lfs)");
    expect(said).toContain("Ask the client for the files");
  });

  test("a key that now belongs to another account is not used", async () => {
    await inApp(async (a) => {
      start(a);
      await connect(a);
      await a.answer("Which repository", { ok: false });
    });
    fake.accounts.set(GITHUB_KEY, "someone-else");
    const listed = fake.calls.filter((call) => call === "repositories").length;
    await inApp(async (a) => {
      start(a);
      await a.choose("authorised for P information", true);
      const dialog = await a.choose("The saved GitHub key did not work", false);
      expect("message" in dialog ? dialog.message : "").toContain("another GitHub account");
    });
    expect(fake.calls.filter((call) => call === "repositories")).toHaveLength(listed);
  });

  test("a key a locked keychain will not remove is never said to be gone", async () => {
    await inApp(async (a) => {
      start(a);
      await connect(a);
      await a.answer("Which repository", { ok: false });
    });
    const locked = { ...world.keyStore, delete: async () => err(keychainUnavailable()) };
    const said = await inApp(
      async (a) => {
        a.controller.invoke("connections", {});
        await a.pick("What to change", "Disconnect GitHub");
      },
      { keyStore: locked },
    );
    expect(said).toContain("could not be removed");
    expect(said).not.toContain("no longer kept here");
    expect(await connectorActions()).toEqual(["connector.connected"]);
  });

  test("disconnecting is audited, removes the key and says to revoke it", async () => {
    await inApp(async (a) => {
      start(a);
      await connect(a);
      await a.answer("Which repository", { ok: false });
    });
    const said = await inApp(async (a) => {
      a.controller.invoke("connections", {});
      await a.pick("What to change", "Disconnect GitHub");
      await a.idle();
      a.controller.invoke("connections", {});
    });
    expect(said).toContain("revoked in GitHub too");
    expect(said).toContain("Nothing is connected");
    expect(await storedKey()).toBeNull();
    expect(await connectorActions()).toEqual(["connector.connected", "connector.disconnected"]);
  });

  test("a key in an environment variable is read when needed, and only its name is kept", async () => {
    world.env.GH_SYNTHETIC = GITHUB_KEY;
    await inApp(async (a) => {
      start(a);
      await a.choose("Connect this engagement to GitHub", true);
      await a.choose("authorised for P information", true);
      await a.choose("Where is the GitHub key", "env");
      await a.choose("Name of the environment variable", "GH_SYNTHETIC");
      await a.answer("Which repository", { ok: false });
    });
    expect(await storedKey()).toBeNull();
    const trail = JSON.stringify(await auditTrail(world, id));
    expect(trail).toContain("GH_SYNTHETIC");
    expect(trail).not.toContain(GITHUB_KEY);
  });

  test("the security profile quotes the code, and no other code is kept", async () => {
    fake = fakeGithub({
      "README.md": "# Synthetic",
      "src/auth.ts": `const key = "${LEAKED}"; await argon2.hash(password);\nconst UNQUOTED = 1;`,
    });
    const said = await inApp(async (a) => {
      start(a);
      await connect(a);
      await chooseDocuments(a, { folder0: false, codeProfile: true, otherPaths: "" });
    });
    expect(said).toContain("Imported from GitHub");
    const files = await storedEvidence(world, id);
    expect(files.map(({ path }) => path)[0]).toBe(
      `github.com/${REPOSITORY}/security profile of the code.txt`,
    );
    const text = JSON.stringify(files);
    expect(text).toContain("src/auth.ts, line 1: const key =");
    expect(text).toContain(`Commit: ${COMMIT}`);
    expect(text).toContain("was not kept, apart from the lines the profile quotes");
    expect(text).not.toContain("UNQUOTED");
    expect(text).not.toContain(LEAKED);
  });
});

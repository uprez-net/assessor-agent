import { afterEach, beforeEach, describe, expect, test } from "bun:test";
import { existsSync, statSync } from "node:fs";
import { mkdir, rm, writeFile } from "node:fs/promises";
import { join } from "node:path";
import { UpdateReport } from "@aa/core";
import { tempDataRoot } from "@aa/store/testing";
import { nonInteractivePrompter, type Prompter } from "#src/prompt/prompter.ts";
import { downloadUpdate, updatesDir } from "#src/update/download.ts";
import { runProgram } from "./run-aa.ts";
import {
  type FakeHost,
  type FakeOptions,
  fakeHost,
  installerBytes,
  LINUX,
  NEXT,
  release,
} from "./update-support.ts";

let dataRoot = "";
beforeEach(async () => {
  dataRoot = await tempDataRoot();
});
afterEach(() => rm(dataRoot, { recursive: true, force: true }));

const answering = (yes: boolean, asked: string[] = []): Prompter => ({
  ...nonInteractivePrompter,
  interactive: true,
  confirm: async ({ message }) => {
    asked.push(message);
    return { ok: true, value: yes };
  },
});
const update = (host: FakeHost, args: string[], prompter: Prompter = nonInteractivePrompter) =>
  runProgram({ updates: host, prompter, env: {} }, ["update", "--data-dir", dataRoot, ...args]);

const INSTALLER = `assessor-agent-${NEXT}-linux-x64-install.sh`;

describe("aa update", () => {
  test("--check shows what changed in each release and installs nothing", async () => {
    const host = fakeHost({ releases: [release(NEXT), release("0.6.1")] });
    const run = await update(host, ["--check"]);
    expect(run.code).toBe(0);
    expect(run.stdout).toContain(`Version ${NEXT} is out; this is 0.6.0.`);
    expect(run.stdout).toContain(`What ${NEXT} brings`);
    expect(run.stdout).toContain("What 0.6.1 brings");
    expect(host.asked).toEqual([]);
    const json = await update(host, ["--check", "--json"]);
    expect(UpdateReport.parse(JSON.parse(json.stdout)).latest).toBe(NEXT);
  });

  test("on a yes: verified, installed with its exact bytes, and the download removed", async () => {
    const host = fakeHost();
    const asked: string[] = [];
    const run = await update(host, [], answering(true, asked));
    expect(asked).toEqual([`Update from 0.6.0 to ${NEXT}?`]);
    expect(host.asked).toEqual(["SHA256SUMS.minisig", "SHA256SUMS", INSTALLER]);
    expect(host.installs.map((i) => i.command.slice(0, 1))).toEqual([["/bin/sh"]]);
    expect(host.installs[0]?.bytes).toBe(new TextDecoder().decode(installerBytes(INSTALLER)));
    expect(host.installs[0]?.options.terminal).toBe(true);
    expect(run.stdout).toContain(`Version ${NEXT} is installed.`);
    expect(existsSync(updatesDir(dataRoot))).toBe(false);
  });

  test("on a no, or with no one to ask, nothing is downloaded", async () => {
    const host = fakeHost();
    expect((await update(host, [], answering(false))).stderr).toContain("not updated");
    const unasked = await update(host, []);
    expect(unasked.code).toBe(1);
    expect(host.asked).toEqual([]);
  });

  test("--yes --json prints one document: how it ended", async () => {
    const run = await update(fakeHost(), ["--yes", "--json"]);
    expect(UpdateReport.parse(JSON.parse(run.stdout)).outcome).toBe("installed");
  });

  test("on Windows the installer is started and its file kept for it", async () => {
    const installed = { ...LINUX, format: "msi", target: "bun-windows-x64" } as const;
    const run = await update(fakeHost({ installed }), ["--yes"]);
    expect(run.stdout).toContain("it finishes once aa has closed");
    expect(existsSync(join(updatesDir(dataRoot), `assessor-agent-${NEXT}-windows-x64.msi`))).toBe(
      true,
    );
  });

  test("a copy no installer placed is told where to get the new version", async () => {
    const host = fakeHost({ installed: null });
    const run = await update(host, ["--yes"]);
    expect(run.code).toBe(1);
    expect(run.stdout).toContain("/releases/tag/v9.9.9");
    expect(run.stderr).toContain("cannot replace itself");
    expect(host.asked).toEqual([]);
  });

  test("the newest version, a release still waiting for its files, and no network", async () => {
    const newest = await update(fakeHost({ releases: [release("0.6.0")] }), ["--yes"]);
    expect(newest.stdout).toBe("Version 0.6.0 is the newest.\n");
    const waiting = await update(fakeHost({ releases: [release(NEXT, [])] }), ["--yes"]);
    expect(waiting.stdout).toContain("try again later");
    const offline = await update(fakeHost({ offline: true }), []);
    expect(offline.code).toBe(3);
  });

  test("an installer that fails is an error, and its file is removed", async () => {
    const run = await update(fakeHost({ installer: "fails" }), ["--yes"]);
    expect(run.code).toBe(3);
    expect(run.stdout).not.toContain("is installed");
    expect(existsSync(updatesDir(dataRoot))).toBe(false);
  });
});

describe("a release that does not verify", () => {
  const refused = async (options: FakeOptions) => {
    const host = fakeHost(options);
    const run = await update(host, ["--yes"]);
    expect(run.code).toBe(2);
    expect(run.stderr).toContain("SECURITY_UPDATE_REFUSED");
    expect(host.installs).toEqual([]);
    expect(existsSync(updatesDir(dataRoot))).toBe(false);
    return host.asked;
  };
  const flip = (name: string) => (file: string, bytes: Uint8Array) => {
    if (file === name) bytes[0] = (bytes[0] ?? 0) ^ 1;
    return bytes;
  };

  test("changed checksums or a changed signature: the installer is not even downloaded", async () => {
    expect(await refused({ serve: flip("SHA256SUMS") })).not.toContain(INSTALLER);
    expect(await refused({ serve: flip("SHA256SUMS.minisig") })).not.toContain(INSTALLER);
  });

  test("a changed installer is deleted and never run", async () => {
    expect(await refused({ serve: flip(INSTALLER) })).toContain(INSTALLER);
  });

  test("a genuine release served under another version's name is refused", async () => {
    // 9.9.9's own signed files, offered as 10.0.0: a replay, which the signed version catches.
    const files = [...release(NEXT).files.keys()].map((f) => f.replace(NEXT, "10.0.0"));
    await refused({ releases: [release("10.0.0", files)] });
  });

  test("another key's signature is refused", async () => {
    const host = fakeHost();
    const { RELEASE_PUBLIC_KEY } = await import("#src/update/release-key.ts");
    const { releases } = host;
    const from = { releases, publicKey: RELEASE_PUBLIC_KEY, version: NEXT, installed: LINUX };
    const result = await downloadUpdate({ ...from, dataRoot });
    expect(result.ok ? "ok" : result.error.code).toBe("SECURITY_UPDATE_REFUSED");
  });
});

describe("the download folder", () => {
  test("is private to this user, and what an earlier update left is cleared first", async () => {
    const dir = updatesDir(dataRoot);
    await mkdir(dir, { recursive: true });
    await writeFile(join(dir, "left-over.msi"), "old");
    const { releases, publicKey } = fakeHost();
    const from = { releases, publicKey, version: NEXT, installed: LINUX, dataRoot };
    const seen: number[] = [];
    const ready = await downloadUpdate({ ...from, onBytes: (n) => seen.push(n) });
    if (!ready.ok) throw new Error(ready.error.message);
    expect(existsSync(join(dir, "left-over.msi"))).toBe(false);
    expect(seen).toEqual([installerBytes(INSTALLER).length]);
    if (process.platform !== "win32") {
      expect(statSync(dir).mode & 0o777).toBe(0o700);
      expect(statSync(ready.value.files[0] ?? "").mode & 0o777).toBe(0o600);
    }
  });
});

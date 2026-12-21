import { describe, expect, test } from "bun:test";
import { join } from "node:path";
import { fixtureAssets } from "@aa/controls/testing";
import { InitReport, systemClock } from "@aa/core";
import { parseManifest } from "#src/engagement/manifest.ts";
import { closeEngagement, openEngagement } from "#src/engagement/session.ts";
import { DEFAULT_ENDPOINT } from "#src/engagement/wizard.ts";
import { nonInteractivePrompter } from "#src/prompt/prompter.ts";
import {
  engagementFolders,
  jsonErrorCode,
  NAME,
  newWorld,
  PASSPHRASE,
  scriptedPrompter,
} from "./engagement-support.ts";

const manifestAt = async (report: InitReport) => {
  const parsed = parseManifest(await Bun.file(join(report.path, "engagement.toml")).text());
  if (!parsed.ok) throw new Error(parsed.error.code);
  return parsed.value;
};

describe("the aa init wizard (FR-1)", () => {
  test("at a terminal it asks each question in order and keeps the answers", async () => {
    const world = await newWorld();
    const endpoint = "http://127.0.0.1:9000/v1";
    const prompter = scriptedPrompter([
      ` ${NAME} `,
      "OS",
      "2000.01",
      endpoint,
      PASSPHRASE,
      PASSPHRASE,
      true,
    ]);
    const result = await world.run(["init", "--json"], { prompter, env: {} });
    expect(result.code).toBe(0);
    expect(prompter.asked).toEqual([
      "Engagement name (kept encrypted)",
      "System classification",
      "ISM release to pin",
      "Model server base URL",
      "New passphrase (at least 12 characters)",
      "The same passphrase again",
      "Make a recovery key (recommended)?",
    ]);
    const report = InitReport.parse(JSON.parse(result.stdout));
    expect(report.recoveryCode).not.toBeNull();
    expect(await manifestAt(report)).toMatchObject({
      classification: "OS",
      ismVersion: "2000.01",
      endpoint,
    });
  });

  test("options answer ahead, and --no-recovery skips the recovery question", async () => {
    const world = await newWorld();
    const prompter = scriptedPrompter([PASSPHRASE, PASSPHRASE]);
    const args = ["init", "--name", NAME, "--class", "S", "--ism", "2000.06", "--endpoint"];
    const result = await world.run([...args, DEFAULT_ENDPOINT, "--no-recovery", "--json"], {
      prompter,
      env: {},
    });
    expect(result.code).toBe(0);
    expect(prompter.asked).toHaveLength(2);
    expect(InitReport.parse(JSON.parse(result.stdout)).recoveryCode).toBeNull();
  });

  test("with no terminal: the newest bundled release, the local endpoint and a recovery key", async () => {
    const world = await newWorld();
    const report = await world.init();
    expect(report.recoveryCode).not.toBeNull();
    expect(await manifestAt(report)).toMatchObject({
      ismVersion: "2000.06",
      endpoint: DEFAULT_ENDPOINT,
    });
  });

  test("with no terminal, a missing --name or --class is named", async () => {
    const world = await newWorld();
    const noName = await world.run(["init", "--class", "P", "--json"]);
    expect(noName.code).toBe(1);
    expect(noName.stdout).toContain("--name is required");
    const noClass = await world.run(["init", "--name", NAME, "--json"]);
    expect(noClass.stdout).toContain("--class is required");
    expect(await engagementFolders(world.dataRoot)).toEqual([]);
  });

  test("an ISM release this build does not bundle is pinned with a warning", async () => {
    const world = await newWorld();
    const report = await world.init("--ism", "2099.12");
    expect((await manifestAt(report)).ismVersion).toBe("2099.12");
    const again = await world.run(["init", "--name", NAME, "--class", "P", "--ism", "2099.12"]);
    expect(again.stderr).toContain("this build does not bundle ISM 2099.12");
  });

  test("with no bundled release, the terminal asks for one and no terminal needs --ism", async () => {
    const world = await newWorld();
    const assets = fixtureAssets();
    const missing = await world.run(["init", "--name", NAME, "--class", "P", "--json"], {
      assets,
    });
    expect(missing.code).toBe(1);
    expect(missing.stdout).toContain("give the release to pin with --ism");
    const prompter = scriptedPrompter([NAME, "P", "2001.02", DEFAULT_ENDPOINT, false]);
    const asked = await world.run(["init", "--json"], { assets, prompter });
    expect(asked.code).toBe(0);
    expect(prompter.asked[2]).toBe("ISM release to pin (YYYY.MM)");
    expect((await manifestAt(InitReport.parse(JSON.parse(asked.stdout)))).ismVersion).toBe(
      "2001.02",
    );
  });

  test("plain http to a LAN host needs --insecure-lan, which warns and is audited", async () => {
    const world = await newWorld();
    const lan = "http://10.0.0.5:8080/v1";
    const refused = await world.run([
      "init",
      "--name",
      NAME,
      "--class",
      "S",
      "--endpoint",
      lan,
      "--json",
    ]);
    expect(refused.code).toBe(2);
    expect(jsonErrorCode(refused)).toBe("SECURITY_ENDPOINT_NOT_ALLOWED");
    expect(await engagementFolders(world.dataRoot)).toEqual([]);
    const created = async (endpoint: string, ...extra: string[]) => {
      const report = await world.init("--endpoint", endpoint, ...extra);
      const deps = {
        ...world,
        clock: systemClock,
        prompter: nonInteractivePrompter,
        warn: () => undefined,
      };
      const opened = await openEngagement(world.dataRoot, report.engagementId, "any", deps);
      if (!opened.ok) throw new Error(opened.error.code);
      const { created: payload } = opened.value.log;
      expect(await closeEngagement(opened.value, "exit")).toMatchObject({ ok: true });
      return payload;
    };
    expect(await created("https://10.0.0.5/v1")).toMatchObject({ insecureLan: false });
    expect(await created(lan, "--insecure-lan")).toMatchObject({
      endpoint: lan,
      insecureLan: true,
    });
    expect(await created(DEFAULT_ENDPOINT)).toMatchObject({ insecureLan: false });
    // The flag allows nothing over https or to loopback, so it is not recorded as used there.
    for (const endpoint of ["https://10.0.0.5/v1", DEFAULT_ENDPOINT]) {
      expect(await created(endpoint, "--insecure-lan")).toMatchObject({ insecureLan: false });
    }
    const warned = await world.run([
      "init",
      "--name",
      NAME,
      "--class",
      "S",
      "--endpoint",
      lan,
      "--insecure-lan",
    ]);
    expect(warned.code).toBe(0);
    expect(warned.stderr).toContain("aa: warning: --insecure-lan");
  });

  test("an OpenAI-compatible base URL on the LAN over plain http takes --insecure-lan too", async () => {
    const world = await newWorld();
    const args = ["init", "--name", NAME, "--class", "S", "--provider", "openai-compatible"];
    const lan = [...args, "--base-url", "http://10.0.0.5:8080/v1", "--model", "synthetic-model"];
    const refused = await world.run([...lan, "--json"]);
    expect(refused.code).toBe(2);
    expect(jsonErrorCode(refused)).toBe("SECURITY_ENDPOINT_NOT_ALLOWED");
    expect(await engagementFolders(world.dataRoot)).toEqual([]);
    const allowed = await world.run([...lan, "--insecure-lan", "--json"]);
    expect(allowed.code).toBe(0);
    expect(allowed.stderr).toContain("aa: warning: --insecure-lan");
    const report = InitReport.parse(JSON.parse(allowed.stdout));
    const deps = {
      ...world,
      clock: systemClock,
      prompter: nonInteractivePrompter,
      warn: () => undefined,
    };
    const opened = await openEngagement(world.dataRoot, report.engagementId, "any", deps);
    if (!opened.ok) throw new Error(opened.error.code);
    // The local server stays on loopback, but the flag was used by the chat model: it is audited.
    expect(opened.value.log.created).toMatchObject({ insecureLan: true });
    expect(await closeEngagement(opened.value, "exit")).toMatchObject({ ok: true });
  });

  test("bad answers are refused before anything is made", async () => {
    const world = await newWorld();
    const cases: [string[], string][] = [
      [["--name", " "], "The name must have 1 to 200 characters"],
      [["--name", NAME, "--endpoint", "http://user:pw@127.0.0.1/v1"], "The endpoint must be"],
      [["--name", NAME, "--endpoint", "not a url"], "The endpoint must be"],
    ];
    for (const [args, message] of cases) {
      const result = await world.run(["init", "--class", "P", "--json", ...args]);
      expect(result.code).toBe(1);
      expect(result.stdout + result.stderr).toContain(message);
    }
    const cancelled = await world.run(["init", "--json"], { prompter: scriptedPrompter([NAME]) });
    expect(jsonErrorCode(cancelled)).toBe("USER_INVALID_ARGUMENT");
    expect(await engagementFolders(world.dataRoot)).toEqual([]);
  });
});

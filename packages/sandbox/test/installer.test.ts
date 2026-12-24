import { describe, expect, test } from "bun:test";
import { mkdtempSync, readFileSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { installerEnv, queryPackages, runInstaller, startInstaller } from "#src/installer.ts";

const options = { terminal: false, env: process.env };
const script = (code: string) => [process.execPath, "-e", code] as const;

describe("starting an installer (decision 0014)", () => {
  test("its end decides the result; a program that is not there is an error", async () => {
    expect((await runInstaller(script("process.exit(0)"), options)).ok).toBe(true);
    const failed = await runInstaller(script("process.exit(7)"), options);
    expect(failed.ok ? "" : failed.error.message).toContain("did not finish");
    const missing = [join(tmpdir(), "no-such-installer")] as const;
    const none = await runInstaller(missing, options);
    expect(none.ok ? "" : none.error.message).toContain("could not be started");
    expect(startInstaller(missing, options).ok).toBe(false);
  });

  test("a question's answer is its output, and only when it succeeds", () => {
    const ask = (code: string) => queryPackages(script(code), process.env);
    expect(ask('process.stdout.write("assessor-agent")')).toBe("assessor-agent");
    expect(ask('process.stdout.write("not owned"); process.exit(1)')).toBeUndefined();
    expect(queryPackages([join(tmpdir(), "no-such-manager")], process.env)).toBeUndefined();
  });

  test("arguments arrive as given: no shell reads them", async () => {
    const dir = mkdtempSync(join(tmpdir(), "aa-installer-"));
    try {
      const out = join(dir, "args.json");
      const args = ["a b", "$(id)", "'; exit 1", "*"];
      const save = `require("fs").writeFileSync(process.argv[1], JSON.stringify(process.argv.slice(2)))`;
      expect((await runInstaller([...script(save), out, ...args], options)).ok).toBe(true);
      expect(JSON.parse(readFileSync(out, "utf8"))).toEqual(args);
    } finally {
      rmSync(dir, { recursive: true, force: true });
    }
  });

  test("no key or other variable of this process reaches it", () => {
    expect(installerEnv({ PATH: "/bin", GEMINI_API_KEY: "synthetic", AA_DATA_DIR: "/x" })).toEqual({
      PATH: "/bin",
    });
  });
});

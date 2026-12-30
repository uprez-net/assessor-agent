import { describe, expect, test } from "bun:test";
import { normalize } from "node:path";
import { runAa as run } from "./run-aa.ts";

const runAa = (args: string[]) => run(args, { AA_DATA_DIR: "/tmp/aa-doctor-test", NO_COLOR: "" });

describe("aa doctor (end to end)", () => {
  test("--offline --json prints the report and exits 0", async () => {
    const { code, stdout } = await runAa(["doctor", "--offline", "--json"]);
    expect(code).toBe(0);
    const report = JSON.parse(stdout);
    expect(report.offline).toBe(true);
    expect(report.dataRoot).toEqual({
      path: normalize("/tmp/aa-doctor-test"),
      source: "AA_DATA_DIR",
    });
    expect(report.platform.os).toBe(process.platform);
  });

  test("--offline piped output is plain text", async () => {
    const { code, stdout } = await runAa(["doctor", "--offline"]);
    expect(code).toBe(0);
    expect(stdout).toContain("aa doctor");
    expect(stdout).not.toContain("\u001b[");
  });
});

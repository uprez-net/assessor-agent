import { describe, expect, test } from "bun:test";
import { fixtureAssets, memoryAssets } from "@aa/controls/testing";
import { AaErrorJson, type Control, ControlsListJson } from "@aa/core";
import { renderControlsText } from "#src/controls/render.ts";
import { runAa, runProgram } from "./run-aa.ts";

const control = (ismId: string, revision: number): Control => ({
  ismId,
  revision,
  updated: "Jan-00",
  statement: "Synthetic statement.",
  guidance: "",
  applicability: ["P"],
  essentialEight: [],
  family: "Guidelines for Synthetic Hardening",
  topic: "Synthetic configuration",
});

describe("renderControlsText", () => {
  test("prints the release, the classification and one line per control", () => {
    const text = renderControlsText({
      ismVersion: "2000.06",
      classification: "P",
      controls: [control("ISM-9001", 1), control("ISM-9004", 3)],
    });
    expect(text).toBe(
      [
        "ISM 2000.06, classification P: 2 controls",
        "  ISM-9001  rev 1  Guidelines for Synthetic Hardening / Synthetic configuration",
        "  ISM-9004  rev 3  Guidelines for Synthetic Hardening / Synthetic configuration",
        "",
      ].join("\n"),
    );
  });
});

describe("aa controls list with no ISM release bundled (in process)", () => {
  const empty = { assets: memoryAssets({}) };

  test("it says so and exits 3 (a packaging fault)", async () => {
    const { code, stdout, stderr } = await runProgram(empty, ["controls", "list", "--class", "P"]);
    expect(code).toBe(3);
    expect(stdout).toBe("");
    expect(stderr).toBe("aa: No ISM release is bundled in this build (INTERNAL_IO)\n");
  });

  test("with --json, the error is one AaErrorJson document on stdout, same exit code", async () => {
    const args = ["controls", "list", "--class", "P", "--json"];
    const { code, stdout, stderr } = await runProgram(empty, args);
    expect(code).toBe(3);
    expect(stderr).toBe("");
    expect(stdout.endsWith("\n")).toBe(true);
    expect(stdout.trimEnd().split("\n")).toHaveLength(1);
    expect(AaErrorJson.parse(JSON.parse(stdout))).toEqual({
      code: "INTERNAL_IO",
      message: "No ISM release is bundled in this build",
    });
  });
});

describe("aa controls list (end to end, the bundled release)", () => {
  test("--class NC --json lists the newest bundled release, ASD's 2026.12.18, from the embedded files", async () => {
    const { code, stdout, stderr } = await runAa(["controls", "list", "--class", "NC", "--json"]);
    expect([code, stderr]).toEqual([0, ""]);
    const document = ControlsListJson.parse(JSON.parse(stdout));
    expect([document.ismVersion, document.controls.length]).toEqual(["2026.12.18", 1053]);
  });

  test("an unknown classification is a usage error", async () => {
    const { code, stderr } = await runAa(["controls", "list", "--class", "SECRETISH"]);
    expect(code).toBe(1);
    expect(stderr).toContain("Allowed choices are NC, OS, P, S, TS");
  });

  test("a malformed --ism version is a usage error", async () => {
    const { code, stderr } = await runAa(["controls", "list", "--class", "P", "--ism", "latest"]);
    expect(code).toBe(1);
    expect(stderr).toContain("expected YYYY.MM or YYYY.MM.DD");
  });

  test("--class is required", async () => {
    const { code, stderr } = await runAa(["controls", "list"]);
    expect(code).toBe(1);
    expect(stderr).toContain("--class");
  });
});

describe("aa controls list over the synthetic fixture releases (end to end, in process)", () => {
  const deps = { assets: fixtureAssets("2000.01", "2000.06") };
  const list = (...args: string[]) => runProgram(deps, ["controls", "list", ...args]);

  test("--json prints a ControlsListJson document for the newest release and exits 0", async () => {
    const { code, stdout, stderr } = await list("--class", "P", "--json");
    expect(code).toBe(0);
    expect(stderr).toBe("");
    const document = ControlsListJson.parse(JSON.parse(stdout));
    expect(document.ismVersion).toBe("2000.06");
    expect(document.classification).toBe("P");
    expect(document.controls).toHaveLength(6);
    expect(document.controls.every((c) => c.applicability.includes("P"))).toBe(true);
  });

  test("text output is the rendered list", async () => {
    const { code, stdout } = await list("--class", "NC");
    expect(code).toBe(0);
    expect(stdout.split("\n")[0]).toBe("ISM 2000.06, classification NC: 4 controls");
    expect(stdout.split("\n").filter((line) => line.startsWith("  ISM-"))).toHaveLength(4);
  });

  test("--ism uses the pinned release exactly", async () => {
    const { code, stdout } = await list("--class", "P", "--ism", "2000.01", "--json");
    expect(code).toBe(0);
    const document = ControlsListJson.parse(JSON.parse(stdout));
    expect([document.ismVersion, document.controls.length]).toEqual(["2000.01", 5]);
  });

  test("a pinned release this build lacks is a user error, as JSON with --json", async () => {
    const { code, stdout, stderr } = await list("--class", "P", "--ism", "2001.01", "--json");
    expect(code).toBe(1);
    expect(stderr).toBe("");
    expect(AaErrorJson.parse(JSON.parse(stdout))).toEqual({
      code: "USER_NOT_FOUND",
      message: "The pinned ISM release is not bundled in this build",
    });
  });

  test("the same error without --json is text on stderr", async () => {
    const { code, stdout, stderr } = await list("--class", "P", "--ism", "2001.01");
    expect(code).toBe(1);
    expect(stdout).toBe("");
    expect(stderr).toBe(
      "aa: The pinned ISM release is not bundled in this build (USER_NOT_FOUND)\n",
    );
  });
});

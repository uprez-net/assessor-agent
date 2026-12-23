import { describe, expect, test } from "bun:test";
import type { FieldSpec, GuiActionSpec } from "@aa/core";
import fc from "fast-check";
import { errorView } from "#src/kit/errors.ts";
import { fieldProblem, formProblems, initialValues, pathKindOf } from "#src/kit/fields.ts";
import { isPaletteKey, paletteKeyLabel } from "#src/kit/keys.ts";
import { paletteMatches } from "#src/kit/Palette.tsx";
import { actOf } from "#src/kit/PromptDialog.tsx";
import { submittedChoice } from "#src/kit/SelectPrompt.tsx";
import { arrangeRows, chosenPosition, compareCells, visibleRows } from "#src/kit/table.ts";
import { took } from "#src/kit/WorkPanel.tsx";

const text = (name: string, extra: Partial<FieldSpec> = {}): FieldSpec =>
  ({ kind: "text", name, label: name, ...extra }) as FieldSpec;

describe("generated form checks", () => {
  test("a required field must be given, an optional one may be blank", () => {
    expect(fieldProblem(text("question", { required: true }), " ")).toBe("question: give a value");
    expect(fieldProblem(text("question"), "")).toBeUndefined();
  });
  test("dates, ISM ids and the search limit are checked with the CLI's own schemas", () => {
    expect(fieldProblem(text("due"), "2026-02-30")).toBe("due: a date as YYYY-MM-DD");
    expect(fieldProblem(text("due"), "2026-12-21")).toBeUndefined();
    expect(fieldProblem(text("controls"), "ISM-1507, ism-1690")).toBeUndefined();
    expect(fieldProblem(text("controls"), "ISM-1507 nope")).toContain("NOPE is not an ISM id");
    expect(fieldProblem(text("limit"), "0")).toContain("a whole number from 1 to");
    expect(fieldProblem(text("limit"), "10")).toBeUndefined();
  });
  test("selects and toggles never block a form; problems are listed by field name", () => {
    const fields: FieldSpec[] = [
      text("question", { required: true }),
      { kind: "toggle", name: "hidden", label: "Hidden" },
    ];
    expect(formProblems(fields, { hidden: true })).toEqual({ question: "question: give a value" });
    expect(formProblems(fields, { question: "x", hidden: false })).toEqual({});
  });
  test("path fields open the right native dialog; others have none", () => {
    expect(pathKindOf(text("path"))).toBe("open-any");
    expect(pathKindOf(text("out"))).toBe("save-file");
    expect(pathKindOf(text("question"))).toBeUndefined();
    expect(pathKindOf({ kind: "toggle", name: "path", label: "x" })).toBeUndefined();
  });
  test("a form starts from each field's initial value, as the terminal app's does", () => {
    const values = initialValues([text("limit", { initial: "10" }), text("question")]);
    expect(values.limit).toBe("10");
  });
});

describe("the palette's shortcut", () => {
  test("is shown as this computer's keyboard has it", () => {
    expect(paletteKeyLabel("MacIntel")).toBe("⌘ K");
    for (const platform of ["Win32", "Linux x86_64", ""])
      expect(paletteKeyLabel(platform)).toBe("Ctrl K");
  });
});

describe("error views", () => {
  test("each exit code maps to its kind, and only internal errors offer a report", () => {
    const user = errorView({ code: "USER_INVALID_ARGUMENT", exitCode: 1, message: "Bad date" });
    expect(user).toMatchObject({
      kind: "user",
      report: false,
      message: "Bad date (USER_INVALID_ARGUMENT)",
    });
    const security = errorView({
      code: "SECURITY_HOSTED_PROVIDER_REFUSED",
      exitCode: 2,
      message: "No",
    });
    expect(security.kind).toBe("security");
    expect(security.next).toContain("only for engagements classified NC");
    expect(errorView({ code: "INTERNAL_IO", exitCode: 3, message: "x" }).report).toBe(true);
  });
});

describe("the data table's pure parts", () => {
  test("only a screenful plus overscan is drawn, and the spacers keep the scroll bar true", () => {
    fc.assert(
      fc.property(
        fc.integer({ min: 0, max: 100_000 }),
        fc.integer({ min: 0, max: 4_000_000 }),
        (total, scrollTop) => {
          const range = visibleRows(total, 34, scrollTop, 420);
          expect(range.end - range.start).toBeLessThanOrEqual(Math.ceil(420 / 34) + 16);
          expect(range.before + (range.end - range.start) * 34 + range.after).toBe(total * 34);
        },
      ),
    );
  });
  test("filtering keeps rows with every word; sorting is stable and numeric-aware", () => {
    const rows = [{ n: "file 10" }, { n: "file 9" }, { n: "other" }];
    const cell = (row: { n: string }) => row.n;
    expect(arrangeRows(rows, cell, ["n"], "FILE", null)).toEqual([0, 1]);
    expect(arrangeRows(rows, cell, ["n"], "", { key: "n", direction: "ascending" })).toEqual([
      1, 0, 2,
    ]);
    expect(arrangeRows(rows, cell, ["n"], "", { key: "n", direction: "descending" })).toEqual([
      2, 0, 1,
    ]);
    expect(compareCells(undefined, 1)).toBe(1);
  });
});

describe("the table's chosen row", () => {
  test("is the first until one is chosen, follows its key, and is none when filtered out", () => {
    expect(chosenPosition(["a", "b", "c"], null)).toBe(0);
    expect(chosenPosition(["c", "a", "b"], "b")).toBe(2);
    expect(chosenPosition(["a"], "b")).toBe(-1);
    expect(chosenPosition([], null)).toBe(-1);
  });
});

describe("small helpers", () => {
  const action = (id: string, engagement: boolean): GuiActionSpec => ({
    id,
    title: id,
    group: "Group",
    fields: [],
    engagement,
    cancellable: false,
  });
  test("the palette leaves out actions that need an engagement while none is open", () => {
    const actions = [action("ingest", true), action("doctor", false)];
    expect(paletteMatches(actions, "", false).map((a) => a.id)).toEqual(["doctor"]);
    expect(paletteMatches(actions, "/ing", true).map((a) => a.id)).toEqual(["ingest"]);
  });
  test("a danger button names the act; a long or empty question falls back", () => {
    expect(actOf("Delete memory item 7? The delete is audited")).toBe("Delete memory item 7");
    expect(actOf("?")).toBe("Yes, go ahead");
    expect(actOf(`${"x".repeat(61)}?`)).toBe("Yes, go ahead");
  });
  test("durations and the palette key", () => {
    expect(took(12_400)).toBe("12 s");
    expect(took(125_000)).toBe("2 min 5 s");
    expect(isPaletteKey({ key: "K", ctrlKey: true, metaKey: false })).toBe(true);
    expect(isPaletteKey({ key: "k", ctrlKey: false, metaKey: false })).toBe(false);
  });
});

describe("a choice prompt's Choose button", () => {
  const rows = [{ value: "synthetic-model-1" }, { value: "synthetic-model-2" }];

  test("submits the picked choice while a row the filter shows holds it", () => {
    expect(submittedChoice("synthetic-model-2", rows, "")).toBe("synthetic-model-2");
  });

  test("submits nothing while the filter hides the picked choice, or shows no row at all", () => {
    expect(submittedChoice("synthetic-model-0", rows, "")).toBeUndefined();
    expect(submittedChoice("synthetic-model-0", [], "")).toBeUndefined();
  });
});

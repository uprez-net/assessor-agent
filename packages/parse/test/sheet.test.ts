import { describe, expect, test } from "bun:test";
import { cellText } from "#src/sheet/cell-text.ts";
import { csvRecords } from "#src/sheet/csv-records.ts";
import { columnLetters, LEADING_GAP_MAX, rowSegment } from "#src/sheet/row-segment.ts";

const records = (text: string) => [...csvRecords(text)];

describe("csvRecords", () => {
  test("reads quoted fields, doubled quotes and line breaks inside quotes", () => {
    expect(records('a,"b ""c"", d"\r\n"x\r\ny",z')).toEqual([
      { fields: ["a", 'b "c", d'], lineStart: 1, lineEnd: 1 },
      { fields: ["x\ny", "z"], lineStart: 2, lineEnd: 3 },
    ]);
  });

  test("is lenient: a quote mid-field is text, text after a closing quote is kept", () => {
    expect(records('a"b,"c"d')).toEqual([{ fields: ['a"b', "cd"], lineStart: 1, lineEnd: 1 }]);
  });

  test("an unclosed quote runs to the end; a trailing comma adds an empty field", () => {
    expect(records('"open\nstill')).toEqual([
      { fields: ["open\nstill"], lineStart: 1, lineEnd: 2 },
    ]);
    expect(records("a,")).toEqual([{ fields: ["a", ""], lineStart: 1, lineEnd: 1 }]);
    expect(records('""')).toEqual([{ fields: [""], lineStart: 1, lineEnd: 1 }]);
  });

  test("blank lines are empty records; a final line break adds none", () => {
    expect(records("a\n\nb\n")).toEqual([
      { fields: ["a"], lineStart: 1, lineEnd: 1 },
      { fields: [""], lineStart: 2, lineEnd: 2 },
      { fields: ["b"], lineStart: 3, lineEnd: 3 },
    ]);
    expect(records("")).toEqual([]);
  });
});

/** A dense row: `cells` placed at their 0-based columns, "" everywhere else. */
const rowOf = (cells: Record<number, string>, width = 0): string[] => {
  const row = new Array<string>(Math.max(width, ...Object.keys(cells).map(Number)) + 1).fill("");
  for (const [col, text] of Object.entries(cells)) row[Number(col)] = text;
  return row;
};

describe("rowSegment", () => {
  test("spans column A to the last cell with text, keeping leading and inner gaps as empty fields", () => {
    expect(rowSegment(4, rowOf({ 1: "b", 3: "d" }, 5))).toEqual({
      text: "\tb\t\td",
      cellRange: "A5:D5",
    });
    expect(rowSegment(0, rowOf({ 2: "c" }))).toEqual({ text: "\t\tc", cellRange: "A1:C1" });
    expect(rowSegment(0, [""])).toBeUndefined();
    expect(rowSegment(0, [])).toBeUndefined();
  });

  test("a row that starts far to the right starts at its first cell, not with thousands of tabs", () => {
    const far = LEADING_GAP_MAX + 1;
    expect(rowSegment(0, rowOf({ [far]: "x" }))).toEqual({
      text: "x",
      cellRange: `${columnLetters(far)}1`,
    });
    expect(rowSegment(0, rowOf({ [LEADING_GAP_MAX]: "x" }))?.text).toBe(
      `${"\t".repeat(LEADING_GAP_MAX)}x`,
    );
  });

  test("puts a cell written on several lines on one line, so a two-line header stays one row (#225)", () => {
    expect(
      rowSegment(0, ["Identifier", "Implementation\nStatus", "Cloud -\r\n  Common ", "a\tb"]),
    ).toEqual({
      text: "Identifier\tImplementation Status\tCloud - Common \ta b",
      cellRange: "A1:D1",
    });
  });

  test("leaves out a range beyond Excel's grid", () => {
    expect(rowSegment(0, rowOf({ 16384: "x" }))).toEqual({ text: "x" });
    expect(rowSegment(1_048_576, ["x"])).toEqual({ text: "x" });
    expect(rowSegment(Number.NaN, ["x"])).toEqual({ text: "x" });
    expect(rowSegment(-1, ["x"])).toEqual({ text: "x" });
    expect(rowSegment(1_048_575, rowOf({ 16383: "x" }))).toEqual({
      text: "x",
      cellRange: "XFD1048576",
    });
  });

  test("names columns in Excel's letters", () => {
    const names = [0, 25, 26, 51, 52, 701, 702, 16_383].map(columnLetters);
    expect(names).toEqual(["A", "Z", "AA", "AZ", "BA", "ZZ", "AAA", "XFD"]);
  });
});

describe("cellText", () => {
  test("formats values as a reader sees them", () => {
    expect(cellText(true)).toBe("TRUE");
    expect(cellText(false)).toBe("FALSE");
    expect(cellText(1.5)).toBe("1.5");
    expect(cellText(new Date(Date.UTC(2025, 0, 2)))).toBe("2025-01-02");
    expect(cellText(new Date(Date.UTC(2025, 0, 2, 9, 30)))).toBe("2025-01-02T09:30:00.000Z");
    expect(cellText(new Date(Number.NaN))).toBe("");
    expect(cellText(null)).toBe("");
    expect(cellText(undefined)).toBe("");
  });
});

import { describe, expect, test } from "bun:test";
import { SETUP_STEP_TITLES } from "@aa/core";
import fc from "fast-check";
import { renderToStaticMarkup } from "react-dom/server";
import { columnsOf, factsOf, labelOf, rowsOf } from "#src/screens/result.ts";
import { SetupScreen } from "#src/screens/SetupScreen.tsx";
import { setupBlocks, setupStepOf } from "#src/screens/setup-progress.ts";
import { AppContext } from "#src/shell/context.ts";
import type { LogEntry } from "#src/state/app-state.ts";
import { AppController } from "#src/state/controller.ts";
import { fakeTransport, memoryStorage } from "./support.ts";

const entry = (id: number, title?: string): LogEntry => ({
  id,
  title,
  text: "t",
  tone: "plain",
  at: 0,
});

describe("command results drawn from --json", () => {
  test("a list of records is a table with every key; plain fields are facts", () => {
    const data = {
      count: 2,
      items: [
        { ismId: "ISM-1", outcome: "met" },
        { ismId: "ISM-2", note: "x" },
      ],
    };
    expect(rowsOf(data)).toHaveLength(2);
    expect(columnsOf(rowsOf(data) ?? [])).toEqual(["ismId", "outcome", "note"]);
    expect(factsOf(data)).toEqual([["Count", "2"]]);
    expect(labelOf("assessmentDate")).toBe("Assessment date");
  });
  test("nothing in a record is dropped: every key is a column", () => {
    fc.assert(
      fc.property(
        fc.array(fc.dictionary(fc.string({ minLength: 1 }), fc.jsonValue()), { minLength: 1 }),
        (rows) => {
          const columns = new Set(columnsOf(rows));
          for (const row of rows)
            for (const key of Object.keys(row)) expect(columns.has(key)).toBe(true);
        },
      ),
    );
  });
});

describe("first-run setup", () => {
  test("the step is the newest block titled with a step since setup began", () => {
    const log = [entry(1, "Model server"), entry(2, "Welcome"), entry(3), entry(4, "Model server")];
    expect(setupStepOf(log, 1)).toBe("server");
    expect(setupStepOf(log, 4)).toBeNull();
    expect(setupBlocks(log, 1).map((e) => e.id)).toEqual([2, 4]);
  });
  test("the screen names every step of aa setup and says nothing leaves but model calls", () => {
    const app = new AppController(fakeTransport(), memoryStorage());
    const html = renderToStaticMarkup(
      <AppContext.Provider value={app}>
        <SetupScreen />
      </AppContext.Provider>,
    );
    for (const title of Object.values(SETUP_STEP_TITLES)) expect(html).toContain(title);
    expect(html).toContain(
      "Nothing leaves this computer except calls to the model server you choose",
    );
    expect(html).toContain("Load answers from file");
  });
});

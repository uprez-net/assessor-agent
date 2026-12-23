import { describe, expect, test } from "bun:test";
import { EngagementId, type GuiActionSpec } from "@aa/core";
import { renderToStaticMarkup } from "react-dom/server";
import { AnalysisScreen } from "#src/screens/AnalysisScreen.tsx";
import { ResultView } from "#src/screens/ResultView.tsx";
import { cellText, factsOf, listsOf } from "#src/screens/result.ts";
import { AppContext } from "#src/shell/context.ts";
import { AppController } from "#src/state/controller.ts";
import { fakeTransport, memoryStorage } from "./support.ts";

const ACTIONS = ["map", "gaps", "controls-list", "controls-diff", "scope-list", "scope-set"];
const spec = (id: string): GuiActionSpec => ({
  id,
  title: `Title of ${id}`,
  group: "Analysis",
  fields: [],
  engagement: id !== "controls-list" && id !== "controls-diff",
  cancellable: id === "map",
});

describe("analysis", () => {
  test("offers map, gaps, controls, ISM changes and scope, and a way to Review", () => {
    const app = new AppController(fakeTransport(), memoryStorage());
    app.state.set((state) => ({
      ...state,
      actions: ACTIONS.map(spec),
      engagement: {
        id: EngagementId.parse("01a296a5-65be-77f4-8108-b822e0599c1d"),
        name: "Synthetic",
        classification: "OS",
        ismVersion: "2000.06",
      },
    }));
    const html = renderToStaticMarkup(
      <AppContext.Provider value={app}>
        <AnalysisScreen />
      </AppContext.Provider>,
    );
    for (const label of ["Map", "Gaps", "Controls", "ISM changes", "Scope", "Mark scope"])
      expect(html).toContain(`>${label}</button>`);
    expect(html).toContain("The model only proposes");
    expect(html).toContain("Review the proposals");
  });

  test("a result with several lists, as aa gaps gives, draws one table each", () => {
    const data = {
      register: [{ file: "a.md" }],
      coverageGaps: [{ ismId: "ISM-1507" }],
      lint: [],
    };
    expect(listsOf(data).map(([key]) => key)).toEqual(["register", "coverageGaps"]);
    const html = renderToStaticMarkup(<ResultView data={data} label="Gaps" />);
    expect(html).toContain(">Register<");
    expect(html).toContain(">Coverage gaps<");
    expect(html).toContain("ISM-1507");
    expect(cellText([])).toBe("none");
    expect(cellText(true)).toBe("yes");
  });
  test("a nested record is a fact per field in words, never JSON (#288)", () => {
    const data = {
      configured: true,
      config: { chat: { provider: "llama-cpp", apiKey: { from: "none" } }, tags: [] },
    };
    expect(factsOf(data)).toEqual([
      ["Configured", "yes"],
      ["Config: chat: provider", "llama-cpp"],
      ["Config: chat: api key: from", "none"],
      ["Config: tags", "none"],
    ]);
    expect(cellText([{ file: "a.md", lines: [1, 2] }])).toBe("file a.md, lines 1; 2");
  });
});

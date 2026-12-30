import { describe, expect, test } from "bun:test";
import { CONNECTOR_INFO, Connector, EngagementId, type GuiActionSpec } from "@aa/core";
import { renderToStaticMarkup } from "react-dom/server";
import { ImportPanel } from "#src/screens/evidence/ImportPanel.tsx";
import { lookReason } from "#src/screens/evidence/library.ts";
import { AppContext } from "#src/shell/context.ts";
import { AppController } from "#src/state/controller.ts";
import { fakeTransport, memoryStorage } from "./support.ts";

const spec = (id: string, lane: "background" | "alone"): GuiActionSpec => ({
  id,
  title: id,
  group: "Evidence",
  fields: [],
  lane,
  engagement: true,
  cancellable: lane === "background",
});

function drawn(more: (transport: ReturnType<typeof fakeTransport>) => void = () => {}) {
  const transport = fakeTransport();
  const app = new AppController(transport, memoryStorage());
  app.state.set((state) => ({
    ...state,
    actions: [spec("import", "background"), spec("connections", "alone")],
  }));
  const engagement = {
    id: EngagementId.parse("01a296a5-65be-77f4-8108-b822e0599c1d"),
    name: "Synthetic",
    classification: "P",
    ismVersion: "2000.06",
  };
  transport.line({ event: "header", engagement, segments: [] });
  more(transport);
  const html = renderToStaticMarkup(
    <AppContext.Provider value={app}>
      <ImportPanel />
    </AppContext.Provider>,
  );
  return { html, cards: html.match(/<button[^>]*import-card.*?<\/button>/g) ?? [], transport };
}

describe("Import from, on the Evidence screen (#303)", () => {
  test("shows each service by its mark and its name, and only a ready one can be pressed", () => {
    const { cards, transport } = drawn();
    expect(cards).toHaveLength(Connector.options.length);
    for (const [index, service] of Connector.options.entries()) {
      const card = cards[index] ?? "";
      const { name, ready } = CONNECTOR_INFO[service];
      expect(card).toContain(name);
      expect(card).toContain(`data-service="${service}"`);
      expect(card).toContain('aria-hidden="true"');
      expect(card.includes("disabled")).toBe(!ready);
      expect(card.includes("Not available yet")).toBe(!ready);
    }
    // Opening the screen asks the engine for nothing: only a press starts an import.
    expect(transport.sent).toEqual([]);
  });

  test("each mark is its own, and none is fetched", () => {
    const { html } = drawn();
    const marks = [...html.matchAll(/<path d="([^"]+)"/g)].map((match) => match[1]);
    expect(new Set(marks.slice(0, 5)).size).toBe(5);
    expect(html).not.toMatch(/(?:src|href)=/);
  });

  test("evidence of an import that did not finish says so in the library", () => {
    const item = { parseStatus: "parsed", chunks: 2, partial: true } as never;
    expect(lookReason(item)).toBe("Partial: its import did not finish");
    expect(lookReason({ ...(item as object), chunks: 0 } as never)).toBe(
      "No text found; Partial: its import did not finish",
    );
  });
});

import { describe, expect, test } from "bun:test";
import type { GuiActionSpec } from "@aa/core";
import type { ComponentType } from "react";
import { renderToStaticMarkup } from "react-dom/server";
import { MemoryScreen, RfiScreen } from "#src/screens/RfiScreen.tsx";
import { AppContext } from "#src/shell/context.ts";
import { AppController } from "#src/state/controller.ts";
import { fakeTransport, memoryStorage } from "./support.ts";

const spec = (id: string): GuiActionSpec => ({
  id,
  title: id,
  group: "x",
  fields: [],
  engagement: true,
  cancellable: false,
});

const draw = (Screen: ComponentType, ids: string[]) => {
  const app = new AppController(fakeTransport(), memoryStorage());
  app.state.set((state) => ({ ...state, actions: ids.map(spec) }));
  return renderToStaticMarkup(
    <AppContext.Provider value={app}>
      <Screen />
    </AppContext.Provider>,
  );
};

describe("requests for information and memory", () => {
  test("every aa rfi command has a place", () => {
    const html = draw(RfiScreen, ["rfi-list", "rfi-add", "rfi-answer", "rfi-close"]);
    for (const label of ["Log", "Raise", "Answer", "Close"])
      expect(html).toContain(`>${label}</button>`);
  });
  test("every aa memory command has a place", () => {
    const html = draw(MemoryScreen, [
      "memory-list",
      "memory-add",
      "memory-search",
      "memory-edit",
      "memory-delete",
    ]);
    for (const label of ["Items", "Add", "Search", "Edit", "Delete"])
      expect(html).toContain(`>${label}</button>`);
  });
});

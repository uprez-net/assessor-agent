import { describe, expect, test } from "bun:test";
import type { GuiActionSpec } from "@aa/core";
import { renderToStaticMarkup } from "react-dom/server";
import { ModelsScreen } from "#src/screens/ModelsScreen.tsx";
import { AppContext } from "#src/shell/context.ts";
import { AppController } from "#src/state/controller.ts";
import { fakeTransport, memoryStorage } from "./support.ts";

const action = (id: string, engagement = true): GuiActionSpec => ({
  id,
  title: `Title of ${id}`,
  group: "Models",
  fields: [],
  engagement,
  cancellable: false,
});

describe("the models screen", () => {
  const app = new AppController(fakeTransport(), memoryStorage());
  app.state.set((state) => ({
    ...state,
    actions: ["model-list", "models", "model-test", "model-forget-key"]
      .map((id) => action(id))
      .concat(action("model-defaults", false)),
  }));
  const html = renderToStaticMarkup(
    <AppContext.Provider value={app}>
      <ModelsScreen />
    </AppContext.Provider>,
  );

  test("offers every model command of the CLI", () => {
    for (const label of ["In force", "Change", "Test", "Forget key", "Recommended"])
      expect(html).toContain(`>${label}</button>`);
  });

  test("with no engagement open, a model command says so instead of running", () => {
    expect(html).toContain("This needs an engagement open.");
    expect(html).toContain("Open an engagement");
  });
});

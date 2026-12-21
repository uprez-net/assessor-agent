import { describe, expect, test } from "bun:test";
import { renderToStaticMarkup } from "react-dom/server";
import { SettingsScreen } from "#src/screens/SettingsScreen.tsx";
import { AppContext } from "#src/shell/context.ts";
import { AppController } from "#src/state/controller.ts";
import { DEFAULT_SETTINGS, SETTINGS_KEY } from "#src/state/settings.ts";
import { fakeTransport, memoryStorage, settle } from "./support.ts";

describe("settings", () => {
  test("the app's own settings, your name, and the way to models and scope", () => {
    const app = new AppController(fakeTransport(), memoryStorage());
    const html = renderToStaticMarkup(
      <AppContext.Provider value={app}>
        <SettingsScreen />
      </AppContext.Provider>,
    );
    for (const words of [
      "Theme",
      "Text size",
      "Lock after this many minutes",
      "Data folder",
      "Your name",
      "Run setup again",
      "Models and API keys",
    ])
      expect(html).toContain(words);
    expect(html).not.toContain("Rule settings");
  });

  test("the idle minutes go to the engine and are kept with the app's settings, nothing else", async () => {
    const transport = fakeTransport();
    transport.reply = () => [];
    const storage = memoryStorage();
    const app = new AppController(transport, storage);
    app.updateSettings({ idleMinutes: 30, theme: "contrast" });
    await settle();
    expect(transport.sent.at(-1)).toMatchObject({ request: "setIdleMinutes", minutes: 30 });
    expect(Object.keys(JSON.parse(storage.data[SETTINGS_KEY] ?? "{}")).sort()).toEqual(
      Object.keys(DEFAULT_SETTINGS).sort(),
    );
  });
});

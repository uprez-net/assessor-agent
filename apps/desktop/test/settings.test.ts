import { describe, expect, test } from "bun:test";
import {
  DEFAULT_SETTINGS,
  loadSettings,
  resolveTheme,
  SETTINGS_KEY,
  saveSettings,
} from "#src/state/settings.ts";
import { memoryStorage } from "./support.ts";

describe("the app's own settings", () => {
  test("keep only non-client values under one key; unknown or bad fields fall back", () => {
    const storage = memoryStorage({
      [SETTINGS_KEY]: JSON.stringify({
        theme: "dark",
        idleMinutes: 5000,
        engagementName: "Client",
      }),
    });
    expect(loadSettings(storage)).toEqual({ ...DEFAULT_SETTINGS, theme: "dark" });
    saveSettings(storage, { ...DEFAULT_SETTINGS, idleMinutes: 30 });
    expect(Object.keys(storage.data)).toEqual([SETTINGS_KEY]);
    expect(Object.keys(JSON.parse(storage.data[SETTINGS_KEY] ?? "{}")).sort()).toEqual(
      ["checkUpdates", "dataDir", "idleMinutes", "setupDone", "textSize", "theme"].sort(),
    );
  });

  test("broken storage falls back to the defaults", () => {
    expect(loadSettings(memoryStorage({ [SETTINGS_KEY]: "{" }))).toEqual(DEFAULT_SETTINGS);
    expect(loadSettings(memoryStorage({ [SETTINGS_KEY]: "7" }))).toEqual(DEFAULT_SETTINGS);
  });

  test("the system theme follows the desktop; a chosen theme stays as chosen", () => {
    expect(resolveTheme("system", true)).toBe("dark");
    expect(resolveTheme("system", false)).toBe("light");
    expect(resolveTheme("contrast", false)).toBe("contrast");
  });
});

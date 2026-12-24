import { IdleMinutes } from "@aa/core";
import { z } from "zod";

/**
 * The app's own settings (P14-T13): only values that say nothing about any client, kept in the
 * webview's local storage under one key. Engagement data never goes there: no name, no evidence,
 * no question, no key, and not the assessor's name either, which is kept for the session only, as
 * the terminal app keeps it.
 */

export const Theme = z.enum(["system", "light", "dark", "contrast"]);
export type Theme = z.infer<typeof Theme>;

export const TextSize = z.enum(["normal", "large", "larger"]);
export type TextSize = z.infer<typeof TextSize>;

export const Settings = z.strictObject({
  theme: Theme,
  textSize: TextSize,
  idleMinutes: IdleMinutes,
  /** The data folder, as `--data-dir`; empty for the default. */
  dataDir: z.string().max(4_096),
  /** Ask GitHub for a newer version once each time the app starts; off by default. */
  checkUpdates: z.boolean(),
  /** True once first-run setup has been finished or skipped. */
  setupDone: z.boolean(),
});
export type Settings = z.infer<typeof Settings>;

export const DEFAULT_SETTINGS: Settings = {
  theme: "system",
  textSize: "normal",
  idleMinutes: 15,
  dataDir: "",
  checkUpdates: false,
  setupDone: false,
};

/** The theme drawn: "system" follows the desktop's light or dark setting. */
export function resolveTheme(theme: Theme, prefersDark: boolean): Exclude<Theme, "system"> {
  if (theme !== "system") return theme;
  return prefersDark ? "dark" : "light";
}

/** The one storage key the app writes. */
export const SETTINGS_KEY = "assessor-agent.settings";

/** The part of the Web Storage API the settings use. */
export interface SettingsStorage {
  getItem(key: string): string | null;
  setItem(key: string, value: string): void;
}

/** The saved settings, each field checked; anything missing or wrong falls back to its default. */
export function loadSettings(storage: SettingsStorage): Settings {
  let saved: unknown;
  try {
    saved = JSON.parse(storage.getItem(SETTINGS_KEY) ?? "{}");
  } catch {
    return DEFAULT_SETTINGS;
  }
  if (typeof saved !== "object" || saved === null) return DEFAULT_SETTINGS;
  const out: Record<string, unknown> = { ...DEFAULT_SETTINGS };
  for (const [key, schema] of Object.entries(Settings.shape)) {
    const value = (saved as Record<string, unknown>)[key];
    if (schema.safeParse(value).success) out[key] = value;
  }
  return Settings.parse(out);
}

/** Saves the settings: only the fields `Settings` defines, checked first. */
export function saveSettings(storage: SettingsStorage, settings: Settings): void {
  storage.setItem(SETTINGS_KEY, JSON.stringify(Settings.parse(settings)));
}

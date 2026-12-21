import { createContext, useContext } from "react";
import type { AppState } from "#src/state/app-state.ts";
import type { AppController, UiState } from "#src/state/controller.ts";
import type { Settings } from "#src/state/settings.ts";
import { useStore } from "#src/state/store.ts";

export const AppContext = createContext<AppController | null>(null);

/** The window's controller; every component below the provider has one. */
export function useApp(): AppController {
  const app = useContext(AppContext);
  if (app === null) throw new Error("useApp outside the AppContext provider");
  return app;
}

/** A part of the engine's state, redrawn when it changes. */
export const useAppState = <S>(select: (state: AppState) => S): S =>
  useStore(useApp().state, select);

/** A part of the window's own state. */
export const useUi = <S>(select: (ui: UiState) => S): S => useStore(useApp().ui, select);

export const useSettings = <S>(select: (settings: Settings) => S): S =>
  useStore(useApp().settings, select);

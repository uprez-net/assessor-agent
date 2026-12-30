import { type JobRequest, jobOf } from "@aa/core";
import { createContext, useContext } from "react";
import { NEEDS_ENGAGEMENT } from "#src/shell/labels.ts";
import type { AppState } from "#src/state/app-state.ts";
import { type Blocked, blockedBy } from "#src/state/blocked.ts";
import type { AppController, Screen, UiState } from "#src/state/controller.ts";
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

/** Says what keeps a request from starting now, or null when nothing does (#302). */
export function useBlocks(): (request: JobRequest) => Blocked | null {
  const jobs = useAppState((state) => state.jobs);
  const actions = useAppState((state) => state.actions);
  return (request) => blockedBy(jobs, jobOf(request, actions));
}

/** What keeps `request` from starting now, or null when nothing does. */
export const useBlocked = (request: JobRequest): Blocked | null => useBlocks()(request);

/** Whether a screen cannot be opened yet: it needs an engagement, and none is open. */
export function useNeedsEngagement(): (screen: Screen) => boolean {
  const open = useAppState((state) => state.engagement !== null);
  return (screen) => !open && NEEDS_ENGAGEMENT.has(screen);
}

export const useSettings = <S>(select: (settings: Settings) => S): S =>
  useStore(useApp().settings, select);

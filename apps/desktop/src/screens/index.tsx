import type { ComponentType } from "react";
import { HomeScreen } from "#src/screens/home/HomeScreen.tsx";
import { ModelsScreen } from "#src/screens/ModelsScreen.tsx";
import { SetupScreen } from "#src/screens/SetupScreen.tsx";
import type { Screen } from "#src/state/controller.ts";

/** What each screen draws (P14-T5 to T15); a screen not listed yet says so. */
export const SCREEN_VIEWS: Partial<Record<Screen, ComponentType>> = {
  setup: SetupScreen,
  home: HomeScreen,
  models: ModelsScreen,
};

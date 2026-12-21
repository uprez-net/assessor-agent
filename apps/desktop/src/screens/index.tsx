import type { ComponentType } from "react";
import { AnalysisScreen } from "#src/screens/AnalysisScreen.tsx";
import { AskScreen } from "#src/screens/ask/AskScreen.tsx";
import { EvidenceScreen } from "#src/screens/evidence/EvidenceScreen.tsx";
import { HomeScreen } from "#src/screens/home/HomeScreen.tsx";
import { ModelsScreen } from "#src/screens/ModelsScreen.tsx";
import { OutputsScreen } from "#src/screens/OutputsScreen.tsx";
import { MemoryScreen, RfiScreen } from "#src/screens/RfiScreen.tsx";
import { ReviewScreen } from "#src/screens/review/ReviewScreen.tsx";
import { SettingsScreen } from "#src/screens/SettingsScreen.tsx";
import { SetupScreen } from "#src/screens/SetupScreen.tsx";
import { SystemScreen } from "#src/screens/SystemScreen.tsx";
import type { Screen } from "#src/state/controller.ts";

/** What each screen draws (P14-T5 to T15); a screen not listed yet says so. */
export const SCREEN_VIEWS: Partial<Record<Screen, ComponentType>> = {
  setup: SetupScreen,
  home: HomeScreen,
  evidence: EvidenceScreen,
  ask: AskScreen,
  analysis: AnalysisScreen,
  rfis: RfiScreen,
  memory: MemoryScreen,
  review: ReviewScreen,
  outputs: OutputsScreen,
  settings: SettingsScreen,
  system: SystemScreen,
  models: ModelsScreen,
};

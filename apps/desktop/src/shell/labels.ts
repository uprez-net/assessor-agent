import type { Screen } from "#src/state/controller.ts";

/** Each screen's name in the navigation and its heading. */
export const SCREEN_LABELS: Readonly<Record<Screen, string>> = {
  setup: "First-run setup",
  home: "Home",
  ask: "Ask",
  evidence: "Evidence",
  analysis: "Analysis",
  review: "Review",
  rfis: "RFIs",
  memory: "Memory",
  outputs: "Outputs",
  models: "Models",
  settings: "Settings",
  system: "System",
};

/** Screens that need an engagement open. */
export const NEEDS_ENGAGEMENT: ReadonlySet<Screen> = new Set([
  "ask",
  "evidence",
  "review",
  "rfis",
  "memory",
  "outputs",
]);

/** "14:05" left on the idle lock, from seconds. */
export function countdown(seconds: number): string {
  const s = Math.max(0, Math.round(seconds));
  const hours = Math.floor(s / 3600);
  const minutes = Math.floor((s % 3600) / 60);
  const rest = String(s % 60).padStart(2, "0");
  return hours > 0 ? `${hours}:${String(minutes).padStart(2, "0")}:${rest}` : `${minutes}:${rest}`;
}

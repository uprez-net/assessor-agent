import type { IconName } from "#src/kit/icons.tsx";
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

/** Each screen's icon, beside its name in the navigation and its heading (#259). */
export const SCREEN_ICONS: Readonly<Record<Screen, IconName>> = {
  setup: "setup",
  home: "home",
  ask: "ask",
  evidence: "evidence",
  analysis: "analysis",
  review: "review",
  rfis: "rfi",
  memory: "memory",
  outputs: "outputs",
  models: "models",
  settings: "settings",
  system: "system",
};

/** What each screen is for, in a sentence or two under its heading (#258). */
export const SCREEN_INTROS: Readonly<Record<Screen, string>> = {
  setup:
    "Check that this computer is ready: the model server, its models and the engine. Nothing is set up behind your back, and you can come back here at any time.",
  home: "Open an engagement to work on it, or create a new one. Each engagement is encrypted under its own passphrase.",
  ask: "Ask a question about the evidence in your own words. Every answer quotes the exact passages it rests on.",
  evidence:
    "Add the client's documents: files, folders or ZIP archives. The app only reads them; the originals are never changed or moved.",
  analysis:
    "Map each control to the evidence that addresses it, then find the gaps. Everything here is a proposal for you to review.",
  review:
    "Go through the model's proposals control by control: accept, edit or reject each one. Only you set an outcome.",
  rfis: "Requests for information: questions to the client about a control, tracked until they are answered and closed.",
  memory:
    "Notes, house-style rules and RFI answers you keep for this engagement, tied to controls if you choose. Edit or delete any of them.",
  outputs:
    "Export the report, seal it so it can be checked later, and verify or export the audit log.",
  models:
    "The AI models this engagement uses: one for chat and proposals, one for embeddings. Change, test or forget a key here.",
  settings:
    "How the app looks and behaves on this computer. These settings hold no engagement data.",
  system:
    "Update the app, check this computer, prepare an issue report, read the glossary and the shortcuts, and see the app's versions.",
};

/** A navigation group's tint, one token each in app.css (`--tint-<name>`). */
export type NavTint = "engagement" | "work" | "deliver" | "app";

/** The left navigation's groups, in order (#255). First-run setup joins the first while not done. */
export const NAV_GROUPS: readonly {
  readonly title: string;
  readonly tint: NavTint;
  readonly screens: readonly Screen[];
}[] = [
  { title: "Engagement", tint: "engagement", screens: ["home"] },
  {
    title: "Work",
    tint: "work",
    screens: ["evidence", "ask", "analysis", "review", "rfis", "memory"],
  },
  { title: "Deliver", tint: "deliver", screens: ["outputs"] },
  { title: "App", tint: "app", screens: ["models", "settings", "system"] },
];

/** The groups as the navigation shows them: setup listed only until it has been completed. */
export function navGroups(setupDone: boolean): typeof NAV_GROUPS {
  if (setupDone) return NAV_GROUPS;
  return NAV_GROUPS.map((group, index) =>
    index === 0 ? { ...group, screens: ["setup", ...group.screens] } : group,
  );
}

/** Screens that need an engagement open. */
export const NEEDS_ENGAGEMENT: ReadonlySet<Screen> = new Set([
  "ask",
  "evidence",
  "review",
  "rfis",
  "memory",
  "outputs",
]);

/** Screens that take the whole pane and scroll inside themselves; the rest are a column (#284). */
export const FILLS_PANE: ReadonlySet<Screen> = new Set(["ask", "review"]);

/** "14:05" left on the idle lock, from seconds. */
export function countdown(seconds: number): string {
  const s = Math.max(0, Math.round(seconds));
  const hours = Math.floor(s / 3600);
  const minutes = Math.floor((s % 3600) / 60);
  const rest = String(s % 60).padStart(2, "0");
  return hours > 0 ? `${hours}:${String(minutes).padStart(2, "0")}:${rest}` : `${minutes}:${rest}`;
}

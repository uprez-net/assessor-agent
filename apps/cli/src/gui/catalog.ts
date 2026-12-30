import { type GuiActionSpec, type GuiEngagementEntry, ok, type Result } from "@aa/core";
import { listEngagementIds } from "@aa/store";
import { actionDescription } from "@aa/ui/pure";
import { loadManifest } from "#src/engagement/manifest.ts";
import type { TuiAction } from "#src/tui/action.ts";

/**
 * The engagements in the data root, as the desktop home list shows them: their plaintext facts
 * only (P14-T6), as the terminal app's picker lists them. The name is encrypted, so it is shown
 * once the engagement is unlocked. Newest first.
 */
export async function listEngagements(dataRoot: string): Promise<Result<GuiEngagementEntry[]>> {
  const ids = await listEngagementIds(dataRoot);
  if (!ids.ok) return ids;
  const entries = await Promise.all(
    ids.value.map(async (id): Promise<GuiEngagementEntry> => {
      const loaded = await loadManifest(dataRoot, id);
      if (!loaded.ok) return { id, readable: false };
      const { classification, ismVersion, createdAt } = loaded.value.manifest;
      return { id, classification, ismVersion, createdAt, readable: true };
    }),
  );
  return ok(entries.toSorted((a, b) => (b.createdAt ?? "").localeCompare(a.createdAt ?? "")));
}

/** One action as the sidecar lists it: its spec, and whether it needs an engagement and can stop. */
export const guiActionSpec = (action: TuiAction): GuiActionSpec => ({
  id: action.id,
  title: action.title,
  ...(actionDescription(action.id) !== undefined && { description: actionDescription(action.id) }),
  group: action.group,
  ...(action.slash !== undefined && { slash: action.slash }),
  ...(action.keywords !== undefined && { keywords: action.keywords }),
  fields: action.fields,
  ...(action.restField !== undefined && { restField: action.restField }),
  ...(action.shortcut !== undefined && { shortcut: action.shortcut }),
  lane: action.lane ?? "alone",
  turn: action.turn ?? action.id,
  ...(action.backgroundIf !== undefined && { backgroundIf: action.backgroundIf }),
  engagement: action.engagement !== false,
  cancellable: action.cancellable === true,
});

import { bundledVersions, type IsmSource } from "@aa/controls";
import type { IsmVersion } from "@aa/core";
import type { OpenEngagement } from "#src/engagement/session.ts";
import type { TuiAction } from "#src/tui/action.ts";

/** The ISM releases this build bundles, oldest first; none when its list cannot be read. */
export function releasesIn(source: Pick<IsmSource, "assets">): readonly IsmVersion[] {
  const versions = bundledVersions(source.assets);
  return versions.ok ? versions.value : [];
}

/** `actions` with each form's choices filled in for this build and the engagement open (#304). */
export function actionsWithChoices(
  actions: readonly TuiAction[],
  source: Pick<IsmSource, "assets">,
  opened: OpenEngagement | null,
): readonly TuiAction[] {
  const facts = { releases: releasesIn(source), pinned: opened?.manifest.ismVersion };
  return actions.map((action) =>
    action.fieldsFor === undefined ? action : { ...action, fields: action.fieldsFor(facts) },
  );
}

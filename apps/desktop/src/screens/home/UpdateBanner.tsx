import { Icon } from "#src/kit/icons.tsx";
import { useApp, useUi } from "#src/shell/context.ts";
import { Button } from "#src/ui/button.tsx";

/** On Home when a check found a newer version: see what changed, or leave it for this session. */
export function UpdateBanner() {
  const app = useApp();
  const update = useUi((ui) => ui.update);
  const hidden = useUi((ui) => ui.updateHidden);
  if (hidden || update?.status !== "available" || update.outcome !== undefined) return null;
  return (
    <section className="banner" aria-label="Update available">
      <p className="banner-heading">
        <Icon name="download" />
        Version {update.latest} is available
      </p>
      <p className="banner-message">This is version {update.current}.</p>
      <div className="form-actions">
        <Button variant="secondary" onClick={() => app.go("system")}>
          See what changed
        </Button>
        <Button variant="ghost" onClick={() => app.ui.set((ui) => ({ ...ui, updateHidden: true }))}>
          Not now
        </Button>
      </div>
    </section>
  );
}

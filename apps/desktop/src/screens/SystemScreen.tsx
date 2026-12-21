import { useState } from "react";
import { HelpSheet } from "#src/kit/AppDialogs.tsx";
import { Gallery } from "#src/kit/Gallery.tsx";
import { ActionPanel } from "#src/screens/ActionPanel.tsx";
import { useApp, useAppState } from "#src/shell/context.ts";

/**
 * System (P14-T15): the installation checks of `aa doctor`, the issue report of `aa support` (no
 * client data; nothing is sent from the app), the keys and commands, and the versions. The kit's
 * gallery is here too, for checking the look in each theme.
 */
export function SystemScreen() {
  const app = useApp();
  const engine = useAppState((state) => state.engine);
  const [gallery, setGallery] = useState(false);
  return (
    <>
      <ActionPanel
        actionId="doctor"
        submitLabel="Check this computer"
        intro="Each check with ok, failed or skipped, and what to do about a failure."
      />
      <ActionPanel
        actionId="support"
        submitLabel="Prepare an issue report"
        intro="The same report as aa support: versions, platform and the checks, with no client data. Nothing is sent from the app; copy it or save it yourself."
      />
      <section className="panel" aria-label="Keys and commands">
        <h2 className="panel-title">Keys and commands</h2>
        <HelpSheet />
      </section>
      <section className="panel" aria-label="About">
        <h2 className="panel-title">About</h2>
        <p>
          Assessor Agent {engine.appVersion ?? ""}, engine {engine.sidecarVersion ?? "not running"}.
          No telemetry and no update check.
        </p>
        <div className="form-actions">
          <button
            type="button"
            className="button button-quiet"
            onClick={() => app.openDialog({ kind: "about" })}
          >
            About Assessor Agent
          </button>
          <button
            type="button"
            className="button button-quiet"
            aria-expanded={gallery}
            onClick={() => setGallery(!gallery)}
          >
            {gallery ? "Hide the component gallery" : "Show the component gallery"}
          </button>
        </div>
      </section>
      {gallery && <Gallery />}
    </>
  );
}

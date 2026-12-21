import { useState } from "react";
import { HelpSheet } from "#src/kit/AppDialogs.tsx";
import { Gallery } from "#src/kit/Gallery.tsx";
import { Icon } from "#src/kit/icons.tsx";
import { ActionPanel } from "#src/screens/ActionPanel.tsx";
import { useApp, useAppState } from "#src/shell/context.ts";

/**
 * System (P14-T15): the installation checks of `aa doctor`, the issue report of `aa support` (no
 * client data; nothing is sent from the app), help (the glossary and setup again, #258), the keys
 * and commands, and the versions. The kit's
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
      <section className="panel" aria-label="Help">
        <h2 className="panel-title">Help</h2>
        <p className="panel-intro">
          The glossary says what each term in the app means. Setup checks the model server, the
          models and this computer again.
        </p>
        <div className="form-actions">
          <button
            type="button"
            className="button button-quiet"
            onClick={() => app.openDialog({ kind: "glossary" })}
          >
            <Icon name="glossary" />
            Open the glossary
          </button>
          <button type="button" className="button button-quiet" onClick={() => app.go("setup")}>
            <Icon name="setup" />
            Run setup again
          </button>
        </div>
      </section>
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

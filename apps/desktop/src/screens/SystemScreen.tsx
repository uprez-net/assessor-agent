import { useState } from "react";
import { HelpSheet } from "#src/kit/AppDialogs.tsx";
import { Gallery } from "#src/kit/Gallery.tsx";
import { Icon } from "#src/kit/icons.tsx";
import { ActionPanel } from "#src/screens/ActionPanel.tsx";
import { UpdatePanel } from "#src/screens/system/UpdatePanel.tsx";
import { useApp, useAppState } from "#src/shell/context.ts";
import { Button } from "#src/ui/button.tsx";

/**
 * System (P14-T15): updates (decision 0014), the installation checks of `aa doctor`, the issue report of `aa support` (no
 * client data; nothing is sent from the app), help (the steps of an assessment, #304, the glossary and setup again, #258), the keys
 * and commands, and the versions. The kit's
 * gallery is here too, for checking the look in each theme.
 */
export function SystemScreen() {
  const app = useApp();
  const engine = useAppState((state) => state.engine);
  const [gallery, setGallery] = useState(false);
  return (
    <>
      <UpdatePanel />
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
          The steps take you through an assessment, from setup to a sealed pack. The glossary says
          what each term in the app means. Setup checks the model server, the models and this
          computer again.
        </p>
        <div className="form-actions">
          <Button variant="secondary" onClick={() => app.openDialog({ kind: "walkthrough" })}>
            <Icon name="help" />
            An assessment, step by step
          </Button>
          <Button variant="secondary" onClick={() => app.openDialog({ kind: "glossary" })}>
            <Icon name="glossary" />
            Open the glossary
          </Button>
          <Button variant="secondary" onClick={() => app.go("setup")}>
            <Icon name="setup" />
            Run setup again
          </Button>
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
          No telemetry. Updates are looked for only when you ask, or at start if Settings says so.
        </p>
        <div className="form-actions">
          <Button variant="secondary" onClick={() => app.openDialog({ kind: "about" })}>
            About Assessor Agent
          </Button>
          <Button variant="secondary" aria-expanded={gallery} onClick={() => setGallery(!gallery)}>
            {gallery ? "Hide the component gallery" : "Show the component gallery"}
          </Button>
        </div>
      </section>
      {gallery && <Gallery />}
    </>
  );
}

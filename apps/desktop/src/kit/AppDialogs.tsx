import { KEYMAP } from "@aa/ui/pure";
import { useState } from "react";
import { Dialog } from "#src/kit/Dialog.tsx";
import { GlossaryList } from "#src/kit/Glossary.tsx";
import { DESKTOP_KEYS } from "#src/kit/keys.ts";
import { Walkthrough } from "#src/kit/Walkthrough.tsx";
import { useApp, useAppState, useUi } from "#src/shell/context.ts";
import { Button } from "#src/ui/button.tsx";
import { Input } from "#src/ui/input.tsx";

/** The keyboard map: the desktop app's own keys, then the terminal app's (one definition). */
export function HelpSheet() {
  const [query, setQuery] = useState("");
  const sections = [{ title: "Desktop app", keys: DESKTOP_KEYS }, ...KEYMAP];
  const words = query.toLowerCase();
  return (
    <>
      <div className="field">
        <label className="field-label" htmlFor="help-search">
          Search the shortcuts
        </label>
        <Input
          id="help-search"
          type="search"
          value={query}
          onChange={(e) => setQuery(e.target.value)}
        />
      </div>
      {sections.map((section) => {
        const keys = section.keys.filter((k) =>
          `${k.keys} ${k.does}`.toLowerCase().includes(words),
        );
        if (keys.length === 0) return null;
        return (
          <section key={section.title}>
            <h3>{section.title}</h3>
            <dl className="keys">
              {keys.map((key) => (
                <div key={`${section.title}-${key.keys}`} className="key-row">
                  <dt>
                    <kbd>{key.keys}</kbd>
                  </dt>
                  <dd>{key.does}</dd>
                </div>
              ))}
            </dl>
          </section>
        );
      })}
    </>
  );
}

/** The app's own dialogs: About, Help, the engine stopping, and closing while work runs. */
export function AppDialogs() {
  const app = useApp();
  const dialog = useUi((ui) => ui.dialog);
  const engine = useAppState((state) => state.engine);
  const close = () => app.openDialog(null);
  if (dialog === null) return null;
  switch (dialog.kind) {
    case "about":
      return (
        <Dialog title="About Assessor Agent" onClose={close}>
          <dl className="facts">
            <dt>App</dt>
            <dd>{engine.appVersion ?? "unknown"}</dd>
            <dt>Engine (aa)</dt>
            <dd>{engine.sidecarVersion ?? "not running"}</dd>
          </dl>
          <p>
            A local-first assistant for IRAP assessors. Nothing leaves this computer except calls to
            the model server an engagement names and a check of GitHub for a newer version, made
            only when you ask for it, or at start if you turn that on in Settings. No telemetry.
          </p>
          <Button onClick={close}>Close</Button>
        </Dialog>
      );
    case "updated":
      return (
        <Dialog title={`Version ${dialog.version} is installed`} onClose={close}>
          <p>Close the app, then open it again to use the new version.</p>
          <div className="form-actions">
            <Button onClick={() => app.quit()}>Close the app</Button>
            <Button variant="secondary" onClick={close}>
              Later
            </Button>
          </div>
        </Dialog>
      );
    case "help":
      return (
        <Dialog title="Help and shortcuts" onClose={close} wide>
          <HelpSheet />
          <Button onClick={close}>Close</Button>
        </Dialog>
      );
    case "walkthrough":
      return (
        <Dialog title="An assessment, step by step" onClose={close} wide>
          <Walkthrough
            onGo={(screen) => {
              close();
              app.go(screen);
            }}
          />
          <Button onClick={close}>Close</Button>
        </Dialog>
      );
    case "glossary":
      return (
        <Dialog title="Glossary" onClose={close} wide>
          <GlossaryList term={dialog.term} />
          <Button onClick={close}>Close</Button>
        </Dialog>
      );
    case "engineStopped":
      return (
        <Dialog title="The engine stopped" danger>
          <p>The engine stopped. Your engagement was locked. Work in hand was not retried.</p>
          <Button onClick={() => void app.restartEngine()}>Restart the engine</Button>
        </Dialog>
      );
    case "closeWhileWorking":
      return (
        <Dialog title="Work is still running" onClose={close} danger>
          <p>Stop the work and lock the engagement, or keep working?</p>
          <div className="form-actions">
            <Button variant="destructive" onClick={() => app.quit()}>
              Stop, lock and quit
            </Button>
            <Button variant="secondary" onClick={close} data-autofocus="">
              Keep working
            </Button>
          </div>
        </Dialog>
      );
    default:
      return null;
  }
}

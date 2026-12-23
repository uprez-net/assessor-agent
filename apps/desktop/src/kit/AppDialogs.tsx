import { KEYMAP } from "@aa/ui/pure";
import { useState } from "react";
import { Dialog } from "#src/kit/Dialog.tsx";
import { GlossaryList } from "#src/kit/Glossary.tsx";
import { DESKTOP_KEYS } from "#src/kit/keys.ts";
import { useApp, useAppState, useUi } from "#src/shell/context.ts";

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
        <input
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
            the model server an engagement names. No telemetry, and no update checks.
          </p>
          <button type="button" className="button" onClick={close}>
            Close
          </button>
        </Dialog>
      );
    case "help":
      return (
        <Dialog title="Help and shortcuts" onClose={close} wide>
          <HelpSheet />
          <button type="button" className="button" onClick={close}>
            Close
          </button>
        </Dialog>
      );
    case "glossary":
      return (
        <Dialog title="Glossary" onClose={close} wide>
          <GlossaryList term={dialog.term} />
          <button type="button" className="button" onClick={close}>
            Close
          </button>
        </Dialog>
      );
    case "engineStopped":
      return (
        <Dialog title="The engine stopped" danger>
          <p>The engine stopped. Your engagement was locked. Work in hand was not retried.</p>
          <button type="button" className="button" onClick={() => void app.restartEngine()}>
            Restart the engine
          </button>
        </Dialog>
      );
    case "closeWhileWorking":
      return (
        <Dialog title="Work is still running" onClose={close} danger>
          <p>Stop the work and lock the engagement, or keep working?</p>
          <div className="form-actions">
            <button type="button" className="button button-danger" onClick={() => app.quit()}>
              Stop, lock and quit
            </button>
            <button type="button" className="button button-quiet" onClick={close} data-autofocus="">
              Keep working
            </button>
          </div>
        </Dialog>
      );
    default:
      return null;
  }
}

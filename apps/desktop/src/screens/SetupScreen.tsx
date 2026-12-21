import { SETUP_STEP_TITLES, SetupStep } from "@aa/core";
import { useState } from "react";
import { openDialog } from "#src/engine/transport.ts";
import { ErrorBanner, OutputBlock } from "#src/kit/Feedback.tsx";
import { setupBlocks, setupStepOf } from "#src/screens/setup-progress.ts";
import { useApp, useAppState } from "#src/shell/context.ts";
import type { Ran } from "#src/state/controller.ts";

type Phase = "welcome" | "running" | "ended";

/**
 * First-run setup (P14-T5): the same guided steps as `aa setup`, run by the sidecar, with no
 * terminal. Each step's question comes as a dialog (Continue, Back, Leave); its findings are
 * shown here under the step's title. Setup stores nothing; the engagement records the choices.
 */
export function SetupScreen() {
  const app = useApp();
  const log = useAppState((state) => state.log);
  const busy = useAppState((state) => state.work !== null);
  const [phase, setPhase] = useState<Phase>("welcome");
  const [since, setSince] = useState(0);
  const [ran, setRan] = useState<Ran | null>(null);
  const step = phase === "welcome" ? "welcome" : (setupStepOf(log, since) ?? "welcome");
  const start = async (from: string) => {
    setSince(log.at(-1)?.id ?? 0);
    setPhase("running");
    setRan(null);
    const result = await app.run("setup", { from }, "Setup");
    setRan(result);
    setPhase("ended");
  };
  const loadAnswers = async () => {
    const [path] = await openDialog({
      title: "Load setup answers",
      filters: [{ name: "JSON", extensions: ["json"] }],
    });
    if (path !== undefined) await start(path);
  };
  const finish = () => {
    app.updateSettings({ setupDone: true });
    app.go("home");
  };
  return (
    <div className="setup">
      <ol className="steps-rail" aria-label="Setup steps">
        {SetupStep.options.map((id, index) => (
          <li key={id} aria-current={id === step ? "step" : undefined}>
            <span className="step-number">{index + 1}</span> {SETUP_STEP_TITLES[id]}
          </li>
        ))}
      </ol>
      {phase === "welcome" && (
        <section className="panel" aria-label="Welcome">
          <p className="lead">
            Assessor Agent helps an IRAP assessor read evidence, map it to ISM controls and draft
            findings, with every claim tied to a quote you can check.
          </p>
          <p>
            Nothing leaves this computer except calls to the model server you choose. There is no
            telemetry and no update check. Setup checks the model server, the models, the OS
            keychain and the installation; it stores nothing, and each engagement records its own
            choices when you create it.
          </p>
          <div className="form-actions">
            <button type="button" className="button" disabled={busy} onClick={() => void start("")}>
              Start setup
            </button>
            <button
              type="button"
              className="button button-quiet"
              disabled={busy}
              onClick={() => void loadAnswers()}
            >
              Load answers from file…
            </button>
            <button type="button" className="button button-quiet" onClick={finish}>
              Skip for now
            </button>
          </div>
        </section>
      )}
      {phase !== "welcome" && (
        <section className="panel" aria-label="What setup found" aria-live="polite">
          {setupBlocks(log, since).map((entry) => (
            <OutputBlock key={entry.id} entry={entry} />
          ))}
          {ran?.reply.errors.map((error) => (
            <ErrorBanner key={`${error.code}:${error.message}`} error={error} />
          ))}
          {phase === "ended" && (
            <div className="form-actions">
              <button type="button" className="button" onClick={finish}>
                Finish
              </button>
              <button type="button" className="button button-quiet" onClick={() => void start("")}>
                Run setup again
              </button>
            </div>
          )}
        </section>
      )}
    </div>
  );
}

import { type GuiPromptAnswer, type ModelProvider, SETUP_MOVES, SETUP_STEP_TITLES } from "@aa/core";
import { useEffect, useState } from "react";
import { openDialog } from "#src/engine/transport.ts";
import { BlockedNote } from "#src/kit/BlockedNote.tsx";
import { ErrorBanner } from "#src/kit/Feedback.tsx";
import { Icon } from "#src/kit/icons.tsx";
import { SetupQuestion, StepFinding, StepRail } from "#src/screens/setup/SetupParts.tsx";
import {
  isServerAddressPrompt,
  questionStepOf,
  type SetupChoice,
} from "#src/screens/setup/setup-view.ts";
import { setupBlocks, setupStepOf } from "#src/screens/setup-progress.ts";
import { useApp, useAppState, useBlocked } from "#src/shell/context.ts";
import type { Ran } from "#src/state/controller.ts";
import { Button } from "#src/ui/button.tsx";

type Phase = "welcome" | "running" | "ended";

/**
 * First-run setup (P14-T5, #260): the same guided steps as `aa setup`, run by the sidecar, with
 * no terminal. Each step is a page in this pane: what it found, with Passed, Needs attention or
 * Failed and the next step, then its question inline, with Continue, Back and Leave setup in the
 * footer (Esc goes back). Setup stores nothing; the engagement records the choices.
 */
export function SetupScreen() {
  const app = useApp();
  const log = useAppState((state) => state.log);
  const blocked = useBlocked({ request: "runAction", actionId: "setup" });
  const busy = blocked !== null;
  const prompt = useAppState((state) => state.prompts[0]);
  const [phase, setPhase] = useState<Phase>("welcome");
  const [since, setSince] = useState(0);
  const [ran, setRan] = useState<Ran | null>(null);
  const [choice, setChoice] = useState<SetupChoice | null>(null);
  const [create, setCreate] = useState(false);
  const inline = phase === "running" && prompt !== undefined;
  // The open question names its step when it comes before the step writes anything (the
  // provider, the address, the models); otherwise the newest step that wrote its findings does.
  const asked = inline && prompt !== undefined ? questionStepOf(prompt) : null;
  const step = phase === "welcome" ? "welcome" : (asked ?? setupStepOf(log, since) ?? "welcome");
  useEffect(() => () => app.ui.set((ui) => ({ ...ui, inlineSetup: false })), [app]);
  const answer = (value: GuiPromptAnswer) => {
    if (prompt === undefined) return;
    // Only the server address is kept as the endpoint: a typed model name never replaces it.
    if (isServerAddressPrompt(prompt) && value.ok && typeof value.value === "string")
      setChoice((was) => (was === null ? was : { ...was, endpoint: value.value as string }));
    void app.answer(prompt.promptId, value);
  };
  useEffect(() => {
    if (!inline) return;
    const onKey = (event: KeyboardEvent) => {
      if (event.key !== "Escape" || document.querySelector("dialog[open]") !== null) return;
      event.preventDefault();
      answer({ ok: false });
    };
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  });
  const finish = (next: SetupChoice | null = null) => {
    app.updateSettings({ setupDone: true });
    app.ui.set((ui) => ({ ...ui, wizardStart: next }));
    app.go("home");
  };
  const start = async (from: string) => {
    setSince(log.at(-1)?.id ?? 0);
    setPhase("running");
    setRan(null);
    setChoice(null);
    setCreate(false);
    app.ui.set((ui) => ({ ...ui, inlineSetup: true }));
    const result = await app.run("setup", { from }, "Setup");
    app.ui.set((ui) => ({ ...ui, inlineSetup: false }));
    setRan(result);
    setPhase("ended");
  };
  useEffect(() => {
    if (phase === "ended" && create && ran?.reply.errors.length === 0) finish(choice ?? {});
  });
  const loadAnswers = async () => {
    const [path] = await openDialog({
      title: "Load setup answers",
      filters: [{ name: "JSON", extensions: ["json"] }],
    });
    if (path !== undefined) await start(path);
  };
  const found = setupBlocks(log, since).filter((entry) => entry.title === SETUP_STEP_TITLES[step]);
  const shown = found.at(-1);
  const provider: ModelProvider | undefined = choice?.provider;
  return (
    <div className="setup">
      <StepRail current={step} ended={phase === "ended" && ran?.reply.errors.length === 0} />
      {phase === "welcome" && (
        <section className="panel" aria-label="Welcome">
          <p className="lead">
            Assessor Agent helps an IRAP assessor read evidence, map it to ISM controls and draft
            findings, with every claim tied to a quote you can check.
          </p>
          <p>
            Nothing leaves this computer except calls to the model server you choose and, only when
            you ask or turn it on, a check of GitHub for a newer version. There is no telemetry.
            Setup checks the model server, the models, the OS keychain and the installation; it
            stores nothing, and each engagement records its own choices when you create it.
          </p>
          <div className="setup-footer">
            <Button disabled={busy} onClick={() => void start("")}>
              <Icon name="chevron-right" />
              Start setup
            </Button>
            <Button variant="secondary" disabled={busy} onClick={() => void loadAnswers()}>
              <Icon name="upload" />
              Load answers from file…
            </Button>
            <Button variant="secondary" onClick={() => finish()}>
              <Icon name="close" />
              Skip for now
            </Button>
          </div>
          <BlockedNote blocked={blocked} />
        </section>
      )}
      {phase !== "welcome" && (
        <section className="panel setup-page" aria-label={SETUP_STEP_TITLES[step]}>
          <h2 className="panel-title">{SETUP_STEP_TITLES[step]}</h2>
          <div aria-live="polite">
            {shown !== undefined && <StepFinding entry={shown} step={step} provider={provider} />}
          </div>
          {ran?.reply.errors.map((error) => (
            <ErrorBanner key={`${error.code}:${error.message}`} error={error} />
          ))}
          {inline && prompt !== undefined && (
            <SetupQuestion
              key={`${prompt.promptId}-${prompt.error ?? ""}`}
              prompt={prompt}
              onAnswer={answer}
              onPicked={(picked) => setChoice({ provider: picked })}
              onCreate={() => {
                setCreate(true);
                answer({ ok: true, value: SETUP_MOVES.continue });
              }}
            />
          )}
          {phase === "ended" && (
            <div className="setup-footer">
              <Button onClick={() => finish(choice ?? {})}>
                <Icon name="add" />
                Create your first engagement
              </Button>
              <Button variant="secondary" onClick={() => finish()}>
                <Icon name="success" />
                Finish
              </Button>
              <Button variant="secondary" onClick={() => void start("")}>
                <Icon name="refresh" />
                Run setup again
              </Button>
            </div>
          )}
        </section>
      )}
    </div>
  );
}

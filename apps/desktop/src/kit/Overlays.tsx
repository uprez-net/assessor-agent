import { useEffect } from "react";
import { AppDialogs } from "#src/kit/AppDialogs.tsx";
import { Dialog } from "#src/kit/Dialog.tsx";
import { isPaletteKey } from "#src/kit/keys.ts";
import { Palette } from "#src/kit/Palette.tsx";
import { PromptDialog } from "#src/kit/PromptDialog.tsx";
import { RunResult } from "#src/kit/RunResult.tsx";
import { useApp, useAppState, useUi } from "#src/shell/context.ts";
import { Button } from "#src/ui/button.tsx";

/**
 * Overlays drawn above every screen (P14-T4): the sidecar's questions first (they hold the work
 * in hand), then the app's own dialogs, the command palette and the result of an action run from
 * it.
 */
export function Overlays() {
  const app = useApp();
  const prompt = useAppState((state) => state.prompts[0]);
  const actions = useAppState((state) => state.actions);
  const open = useAppState((state) => state.engagement !== null);
  const palette = useUi((ui) => ui.palette);
  const ran = useUi((ui) => ui.ran);
  // Setup draws its own questions in its pane (#260); everywhere else they come as dialogs.
  const inline = useUi((ui) => ui.inlineSetup && ui.screen === "setup");
  useEffect(() => {
    const onKey = (event: KeyboardEvent) => {
      if (isPaletteKey(event)) {
        event.preventDefault();
        app.ui.set((ui) => ({ ...ui, palette: !ui.palette }));
      } else if (event.key === "F1") {
        event.preventDefault();
        app.openDialog({ kind: "help" });
      }
    };
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, [app]);
  const closePalette = () => app.ui.set((ui) => ({ ...ui, palette: false }));
  return (
    <>
      {prompt !== undefined && inline ? null : prompt !== undefined ? (
        <PromptDialog
          key={`${prompt.promptId}-${prompt.error ?? ""}`}
          prompt={prompt}
          onAnswer={(a) => void app.answer(prompt.promptId, a)}
        />
      ) : (
        <>
          <AppDialogs />
          {palette && (
            <Palette
              actions={actions}
              engagementOpen={open}
              onClose={closePalette}
              onRun={async (action, values) => {
                const result = await app.runShown(action, values);
                // Background work ends while the assessor is busy elsewhere: its notice says so.
                const quiet = action.lane === "background" && result?.reply.errors.length === 0;
                if (!quiet) app.ui.set((ui) => ({ ...ui, ran: result }));
              }}
            />
          )}
          {ran !== null && !palette && (
            <Dialog
              title={ran.title}
              onClose={() => app.ui.set((ui) => ({ ...ui, ran: null }))}
              wide
            >
              <RunResult ran={ran} onReport={() => app.go("system")} />
              <Button onClick={() => app.ui.set((ui) => ({ ...ui, ran: null }))}>Close</Button>
            </Dialog>
          )}
        </>
      )}
    </>
  );
}

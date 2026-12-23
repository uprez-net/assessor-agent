import { useEffect } from "react";
import { Toasts } from "#src/kit/Feedback.tsx";
import { Icon } from "#src/kit/icons.tsx";
import { Overlays } from "#src/kit/Overlays.tsx";
import { SCREEN_VIEWS } from "#src/screens/index.tsx";
import { useApp, useAppState, useSettings, useUi } from "#src/shell/context.ts";
import { HeaderBar } from "#src/shell/HeaderBar.tsx";
import { FILLS_PANE, SCREEN_ICONS, SCREEN_INTROS, SCREEN_LABELS } from "#src/shell/labels.ts";
import { Nav } from "#src/shell/Nav.tsx";
import { WorkStrip } from "#src/shell/WorkStrip.tsx";
import { resolveTheme } from "#src/state/settings.ts";

const DARK_QUERY = "(prefers-color-scheme: dark)";

/** Theme and text size on the document, from the settings (no engagement data). */
function useAppearance(): void {
  const theme = useSettings((s) => s.theme);
  const textSize = useSettings((s) => s.textSize);
  useEffect(() => {
    const query = window.matchMedia(DARK_QUERY);
    const apply = () => {
      document.documentElement.dataset.theme = resolveTheme(theme, query.matches);
      document.documentElement.dataset.textSize = textSize;
    };
    apply();
    query.addEventListener("change", apply);
    return () => query.removeEventListener("change", apply);
  }, [theme, textSize]);
}

/**
 * The window (P14-T3): a quiet sidebar with the screens on the left, and one focused pane with
 * the terminal app's header bar, the screen and the work strip. Any key or click restarts the
 * idle lock's wait.
 */
export function App() {
  const app = useApp();
  const screen = useUi((ui) => ui.screen);
  const log = useAppState((state) => state.log);
  useAppearance();
  useEffect(() => {
    const touch = () => app.activity();
    window.addEventListener("keydown", touch, true);
    window.addEventListener("pointerdown", touch, true);
    return () => {
      window.removeEventListener("keydown", touch, true);
      window.removeEventListener("pointerdown", touch, true);
    };
  }, [app]);
  const View = SCREEN_VIEWS[screen];
  return (
    <div className="app">
      <Nav />
      <div className="pane">
        <HeaderBar />
        <main
          className={FILLS_PANE.has(screen) ? "main main-fill" : "main"}
          aria-labelledby="screen-title"
        >
          <div className="main-inner">
            <h1 id="screen-title" className="screen-title">
              <Icon name={SCREEN_ICONS[screen]} />
              {SCREEN_LABELS[screen]}
            </h1>
            <p className="screen-intro">{SCREEN_INTROS[screen]}</p>
            {View === undefined ? <p className="empty">This screen is not ready yet.</p> : <View />}
          </div>
        </main>
        <Toasts entries={log} onDismiss={(id) => app.dismiss(id)} />
        <WorkStrip />
      </div>
      <Overlays />
    </div>
  );
}

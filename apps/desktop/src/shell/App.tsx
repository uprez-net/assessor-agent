import { useEffect } from "react";
import { Overlays } from "#src/kit/Overlays.tsx";
import { SCREEN_VIEWS } from "#src/screens/index.tsx";
import { useApp, useSettings, useUi } from "#src/shell/context.ts";
import { HeaderBar } from "#src/shell/HeaderBar.tsx";
import { SCREEN_LABELS } from "#src/shell/labels.ts";
import { Nav } from "#src/shell/Nav.tsx";
import { WorkStrip } from "#src/shell/WorkStrip.tsx";

/** Theme and text size on the document, from the settings (no engagement data). */
function useAppearance(): void {
  const theme = useSettings((s) => s.theme);
  const textSize = useSettings((s) => s.textSize);
  useEffect(() => {
    document.documentElement.dataset.theme = theme;
    document.documentElement.dataset.textSize = textSize;
  }, [theme, textSize]);
}

/**
 * The window (P14-T3): the left navigation, the terminal app's header bar, the screen, and the
 * work strip at the bottom. Any key or click restarts the idle lock's wait.
 */
export function App() {
  const app = useApp();
  const screen = useUi((ui) => ui.screen);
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
      <HeaderBar />
      <div className="body">
        <Nav />
        <main className="main" aria-labelledby="screen-title">
          <h1 id="screen-title" className="screen-title">
            {SCREEN_LABELS[screen]}
          </h1>
          {View === undefined ? <p className="empty">This screen is not ready yet.</p> : <View />}
        </main>
      </div>
      <WorkStrip />
      <Overlays />
    </div>
  );
}

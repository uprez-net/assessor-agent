import { StrictMode } from "react";
import { createRoot } from "react-dom/client";
import { tauriTransport } from "#src/engine/transport.ts";
import { App } from "#src/shell/App.tsx";
import { AppContext } from "#src/shell/context.ts";
import { AppController } from "#src/state/controller.ts";

/** The window's one controller: the engine, its state, and the app's own settings. */
const controller = new AppController(tauriTransport, window.localStorage);
const root = document.getElementById("root");
if (root !== null) {
  createRoot(root).render(
    <StrictMode>
      <AppContext.Provider value={controller}>
        <App />
      </AppContext.Provider>
    </StrictMode>,
  );
}
void controller.boot();

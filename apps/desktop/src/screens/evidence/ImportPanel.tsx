import { CONNECTOR_INFO, CONNECTOR_NOT_READY, Connector } from "@aa/core";
import { useState } from "react";
import { BlockedNote } from "#src/kit/BlockedNote.tsx";
import { Icon } from "#src/kit/icons.tsx";
import { RunResult } from "#src/kit/RunResult.tsx";
import { ServiceIcon } from "#src/kit/ServiceIcon.tsx";
import { useApp, useAppState, useBlocked, useUi } from "#src/shell/context.ts";
import type { Ran } from "#src/state/controller.ts";
import { Button } from "#src/ui/button.tsx";

/**
 * Import from (#303): one card for each service, with its mark. A card starts the shared `import`
 * action, whose questions (sign in, which repository, which documents) come as dialogs, so the
 * screen has nothing to fill in. A service that is not ready says so and cannot be pressed.
 */
export function ImportPanel() {
  const app = useApp();
  const imported = useUi((ui) => ui.finished.import)?.runs.at(-1);
  const [changed, setChanged] = useState<Ran | null>(null);
  const actions = useAppState((state) => state.actions);
  const blocked = useBlocked({ request: "runAction", actionId: "import" });
  const connectionsBlocked = useBlocked({ request: "runAction", actionId: "connections" });
  const run = async (actionId: string, fields = {}) => {
    const spec = actions.find((action) => action.id === actionId);
    // An import runs in the background, so the app keeps its result; a changed connection is here.
    if (spec !== undefined) setChanged(await app.runShown(spec, fields));
  };
  const shown = [imported, changed].filter((ran) => ran !== undefined && ran !== null);
  return (
    <section className="panel" aria-label="Import from">
      <h2 className="panel-title">Import from</h2>
      <p className="panel-intro">
        Read documents straight from a service the client uses. You see the list before anything is
        collected.
      </p>
      <div className="provider-cards import-cards">
        {Connector.options.map((service) => {
          const { name, brings, ready } = CONNECTOR_INFO[service];
          return (
            <button
              key={service}
              type="button"
              className="provider-card import-card"
              disabled={!ready || blocked !== null}
              onClick={() => void run("import", { provider: service })}
            >
              <span className="provider-card-name">
                <ServiceIcon service={service} />
                {name}
              </span>
              <span className="provider-card-text">{ready ? brings : CONNECTOR_NOT_READY}</span>
            </button>
          );
        })}
      </div>
      <BlockedNote blocked={blocked} />
      <div className="form-actions">
        <Button
          variant="secondary"
          disabled={connectionsBlocked !== null}
          onClick={() => void run("connections")}
        >
          <Icon name="key" />
          Connections
        </Button>
      </div>
      {shown.map((ran) => (
        <div key={ran.title} className="panel-result" aria-live="polite">
          <RunResult ran={ran} onReport={() => app.go("system")} />
        </div>
      ))}
    </section>
  );
}

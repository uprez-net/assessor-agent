import { Card } from "#src/kit/Card.tsx";
import { InfoButton } from "#src/kit/Help.tsx";
import { Icon } from "#src/kit/icons.tsx";
import { useApp } from "#src/shell/context.ts";

/**
 * Home's first steps when no engagement is open (#255): check the model server, create an
 * engagement, then add evidence. Each step is a button to the place it is done.
 */
export function GetStarted({ onNew, busy }: { onNew: () => void; busy: boolean }) {
  const app = useApp();
  return (
    <Card
      title="Get started"
      icon="help"
      label="Get started"
      description="Three steps take you from a new install to your first question."
    >
      <div className="get-started">
        <ol>
          <li>
            Check that the model server and the engine are ready.{" "}
            <InfoButton topic="the model server" term="model-server" />
          </li>
          <li>
            Create an engagement for the system you are assessing.{" "}
            <InfoButton topic="engagements" term="engagement" />
          </li>
          <li>Add the client's evidence: files, folders or ZIP archives.</li>
        </ol>
        <div className="form-actions">
          <button type="button" className="button button-quiet" onClick={() => app.go("setup")}>
            <Icon name="setup" />
            Check the setup
          </button>
          <button type="button" className="button" disabled={busy} onClick={onNew}>
            <Icon name="add" />
            New engagement
          </button>
        </div>
      </div>
    </Card>
  );
}

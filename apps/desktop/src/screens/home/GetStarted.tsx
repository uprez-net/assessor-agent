import { Card } from "#src/kit/Card.tsx";
import { InfoButton } from "#src/kit/Help.tsx";
import { Icon } from "#src/kit/icons.tsx";
import { useApp } from "#src/shell/context.ts";
import { Button } from "#src/ui/button.tsx";

/**
 * Home's first steps when no engagement is open (#255): check the model server, create an
 * engagement, then add evidence. Creating one is the list's own button, so the view keeps one
 * primary action (#287).
 */
export function GetStarted() {
  const app = useApp();
  return (
    <div className="get-started">
      <Card
        title="Get started"
        icon="help"
        description="Three steps take you from a new install to your first question."
        actions={
          <>
            <Button variant="secondary" onClick={() => app.go("setup")}>
              <Icon name="setup" />
              Check the setup
            </Button>
            <Button variant="secondary" onClick={() => app.openDialog({ kind: "walkthrough" })}>
              <Icon name="help" />
              See every step
            </Button>
          </>
        }
      >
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
      </Card>
    </div>
  );
}

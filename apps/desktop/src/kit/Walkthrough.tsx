import { WALKTHROUGH } from "#src/kit/walkthrough.ts";
import { SCREEN_LABELS } from "#src/shell/labels.ts";
import type { Screen } from "#src/state/controller.ts";
import { Button } from "#src/ui/button.tsx";

/** The steps of an assessment (#304), each with a way to its screen. */
export function Walkthrough({ onGo }: { onGo: (screen: Screen) => void }) {
  return (
    <ol className="walkthrough">
      {WALKTHROUGH.map((step) => (
        <li key={step.title}>
          <h3>{step.title}</h3>
          <p>{step.act}</p>
          <p>
            <strong>You should see: </strong>
            {step.see}
          </p>
          <p>
            <strong>If not: </strong>
            {step.ifNot}
          </p>
          <Button variant="secondary" size="sm" onClick={() => onGo(step.screen)}>
            Go to {SCREEN_LABELS[step.screen]}
            <span className="visually-hidden">: {step.title}</span>
          </Button>
        </li>
      ))}
    </ol>
  );
}

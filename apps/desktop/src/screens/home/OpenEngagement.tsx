import { Badge } from "#src/kit/Badge.tsx";
import { Icon, type IconName } from "#src/kit/icons.tsx";
import { useApp, useAppState } from "#src/shell/context.ts";
import type { Screen } from "#src/state/controller.ts";

const NEXT: readonly {
  readonly screen: Screen;
  readonly label: string;
  readonly icon: IconName;
}[] = [
  { screen: "evidence", label: "Add evidence", icon: "evidence" },
  { screen: "ask", label: "Ask a question", icon: "ask" },
  { screen: "analysis", label: "Map and find gaps", icon: "analysis" },
  { screen: "review", label: "Review the proposals", icon: "review" },
];

/** The engagement open now (P14-T6): its facts, where to go next, and Lock and Switch. */
export function OpenEngagement() {
  const app = useApp();
  const engagement = useAppState((state) => state.engagement);
  if (engagement === null) return null;
  return (
    <section className="panel" aria-label="Open engagement">
      <h2 className="panel-title">{engagement.name}</h2>
      <p className="panel-intro">
        <Badge tone="primary" icon="lock">
          {engagement.classification}
        </Badge>{" "}
        ISM {engagement.ismVersion}
      </p>
      <div className="form-actions">
        {NEXT.map((next) => (
          <button
            key={next.screen}
            type="button"
            className="button button-quiet"
            onClick={() => app.go(next.screen)}
          >
            <Icon name={next.icon} />
            {next.label}
          </button>
        ))}
      </div>
    </section>
  );
}

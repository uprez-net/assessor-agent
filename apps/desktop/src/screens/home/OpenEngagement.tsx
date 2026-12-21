import { useApp, useAppState } from "#src/shell/context.ts";
import type { Screen } from "#src/state/controller.ts";

const NEXT: readonly { readonly screen: Screen; readonly label: string }[] = [
  { screen: "evidence", label: "Add evidence" },
  { screen: "ask", label: "Ask a question" },
  { screen: "analysis", label: "Map and find gaps" },
  { screen: "review", label: "Review the proposals" },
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
        <span className="badge">{engagement.classification}</span> ISM {engagement.ismVersion}
      </p>
      <div className="form-actions">
        {NEXT.map((next) => (
          <button
            key={next.screen}
            type="button"
            className="button button-quiet"
            onClick={() => app.go(next.screen)}
          >
            {next.label}
          </button>
        ))}
      </div>
    </section>
  );
}

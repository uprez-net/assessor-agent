import { ActionScreen } from "#src/screens/ActionScreen.tsx";
import { useApp } from "#src/shell/context.ts";
import { Button } from "#src/ui/button.tsx";

/**
 * Analysis (P14-T10): map evidence to controls, find gaps and draft requests, the controls in
 * scope, what changed between ISM releases, and the scope marks. The model only proposes; every
 * outcome is the assessor's, set in Review.
 */
export function AnalysisScreen() {
  const app = useApp();
  return (
    <>
      <ActionScreen
        label="Analysis"
        choices={[
          {
            id: "map",
            label: "Map",
            icon: "map",
            intro:
              "Proposes an outcome for each control from the evidence, with the quotes it rests on. Leave the controls empty for every control in scope. The model only proposes: you decide in Review. Stop keeps the proposals already made; a new run starts again from the first control.",
          },
          {
            id: "gaps",
            label: "Gaps",
            icon: "gaps",
            intro:
              "Runs the rules over the evidence: the register, coverage gaps, document currency, cross-references and lint findings, then drafts requests for information and, unless rules only, proposals for the gaps' controls. A rule whose setting is missing is skipped; set it in Settings, Rules.",
          },
          {
            id: "controls-list",
            label: "Controls",
            icon: "verify",
            intro: "The ISM controls in scope for a classification and release.",
          },
          {
            id: "controls-diff",
            label: "ISM changes",
            icon: "refresh",
            intro:
              "What changed between the pinned ISM release and another bundled one: added, removed and revised controls.",
          },
          {
            id: "scope-list",
            label: "Scope",
            icon: "search",
            autoRun: true,
            intro: "The controls marked in or out of scope, with the reasons (kept encrypted).",
          },
          {
            id: "scope-set",
            label: "Mark scope",
            icon: "edit",
            intro:
              "Mark a control in or out of scope. The reason is required, kept encrypted and audited, as the CAF asks.",
          },
        ]}
      />
      <p className="panel-intro">
        <Button variant="secondary" onClick={() => app.go("review")}>
          Review the proposals
        </Button>
      </p>
    </>
  );
}

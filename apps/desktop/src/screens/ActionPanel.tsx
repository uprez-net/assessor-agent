import type { FieldValues } from "@aa/core";
import { type ReactNode, useId, useState } from "react";
import { resultData } from "#src/engine/client.ts";
import { GeneratedForm } from "#src/kit/Form.tsx";
import { RunResult } from "#src/kit/RunResult.tsx";
import { ResultView } from "#src/screens/ResultView.tsx";
import { useApp, useAppState } from "#src/shell/context.ts";
import type { Ran } from "#src/state/controller.ts";

export interface ActionPanelProps {
  readonly actionId: string;
  /** What the action is for, in a sentence, above its form. */
  readonly intro?: ReactNode;
  readonly submitLabel?: string;
  readonly initial?: FieldValues;
  readonly onDone?: (ran: Ran) => void;
}

/**
 * One action of the registry as a panel (P14-T5 to T15): its form from the field specs, run
 * through the sidecar exactly as its `aa` command runs, then its result as facts and a table
 * (the `--json` data) with the CLI's own text one click away.
 */
export function ActionPanel({
  actionId,
  intro,
  submitLabel = "Run",
  initial,
  onDone,
}: ActionPanelProps) {
  const app = useApp();
  const spec = useAppState((state) => state.actions.find((action) => action.id === actionId));
  const busy = useAppState((state) => state.work !== null);
  const [ran, setRan] = useState<Ran | null>(null);
  const titleId = useId();
  if (spec === undefined) return <p className="empty">Loading the actions…</p>;
  const run = async (values: FieldValues) => {
    const result = await app.run(spec.id, values, spec.title);
    setRan(result);
    onDone?.(result);
  };
  const data = ran === null ? undefined : resultData(ran.reply, spec.id);
  return (
    <section className="panel" aria-labelledby={titleId}>
      <h2 id={titleId} className="panel-title">
        {spec.title}
      </h2>
      {intro !== undefined && <p className="panel-intro">{intro}</p>}
      {spec.fields.length > 0 ? (
        <GeneratedForm
          fields={spec.fields}
          submitLabel={submitLabel}
          initial={initial}
          busy={busy}
          onSubmit={(values) => void run(values)}
        />
      ) : (
        <button type="button" className="button" disabled={busy} onClick={() => void run({})}>
          {submitLabel}
        </button>
      )}
      {ran !== null && (
        <div className="panel-result">
          {data !== undefined && <ResultView data={data} label={spec.title} />}
          <RunResult ran={ran} textFolded={data !== undefined} onReport={() => app.go("system")} />
        </div>
      )}
    </section>
  );
}

import type { FieldValues } from "@aa/core";
import { type ReactNode, useEffect, useId, useState } from "react";
import { resultData } from "#src/engine/client.ts";
import { revealInFolder } from "#src/engine/transport.ts";
import { Dialog } from "#src/kit/Dialog.tsx";
import { EmptyState } from "#src/kit/Feedback.tsx";
import { GeneratedForm } from "#src/kit/Form.tsx";
import { RunResult } from "#src/kit/RunResult.tsx";
import { ResultView } from "#src/screens/ResultView.tsx";
import { useApp, useAppState } from "#src/shell/context.ts";
import type { Ran } from "#src/state/controller.ts";

/** Where an action wrote, from the folder or file the assessor chose: what Reveal in folder shows. */
export function writtenTo(values: FieldValues): string | null {
  for (const name of ["out", "folder"]) {
    const value = values[name];
    if (typeof value === "string" && value.trim() !== "") return value.trim();
  }
  return null;
}

export interface ActionPanelProps {
  readonly actionId: string;
  /** What the action is for, in a sentence, above its form. */
  readonly intro?: ReactNode;
  readonly submitLabel?: string;
  readonly initial?: FieldValues;
  readonly onDone?: (ran: Ran) => void;
  /** Runs once when shown, for an action with no fields that only reads, such as a list. */
  readonly autoRun?: boolean;
  /** Asked before an action with no fields runs, for one that takes long or changes much. */
  readonly confirm?: string;
  /** Draws the `--json` result its own way, in place of the facts and table. */
  readonly renderData?: (data: unknown) => ReactNode;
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
  autoRun = false,
  confirm,
  renderData,
}: ActionPanelProps) {
  const app = useApp();
  const spec = useAppState((state) => state.actions.find((action) => action.id === actionId));
  const busy = useAppState((state) => state.work !== null);
  const [ran, setRan] = useState<Ran | null>(null);
  const [asking, setAsking] = useState(false);
  const [written, setWritten] = useState<string | null>(null);
  const open = useAppState((state) => state.engagement !== null);
  const titleId = useId();
  const blocked = spec?.engagement === true && !open;
  const run = async (values: FieldValues) => {
    if (spec === undefined) return;
    const result = await app.run(spec.id, values, spec.title);
    setRan(result);
    setWritten(result.reply.errors.length === 0 ? writtenTo(values) : null);
    onDone?.(result);
  };
  const shouldAutoRun = autoRun && spec !== undefined && !blocked && spec.fields.length === 0;
  // biome-ignore lint/correctness/useExhaustiveDependencies: runs once when the action can run
  useEffect(() => {
    if (shouldAutoRun) void run({});
  }, [shouldAutoRun]);
  if (spec === undefined) return <p className="empty">Loading the actions…</p>;
  if (blocked)
    return (
      <EmptyState
        title={spec.title}
        action={
          <button type="button" className="button" onClick={() => app.go("home")}>
            Open an engagement
          </button>
        }
      >
        This needs an engagement open.
      </EmptyState>
    );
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
        <button
          type="button"
          className="button"
          disabled={busy}
          onClick={() => (confirm === undefined ? void run({}) : setAsking(true))}
        >
          {submitLabel}
        </button>
      )}
      {asking && confirm !== undefined && (
        <Dialog title={`${submitLabel}?`} onClose={() => setAsking(false)}>
          <p className="dialog-message">{confirm}</p>
          <div className="form-actions">
            <button
              type="button"
              className="button"
              onClick={() => {
                setAsking(false);
                void run({});
              }}
            >
              {submitLabel}
            </button>
            <button type="button" className="button button-quiet" onClick={() => setAsking(false)}>
              Cancel
            </button>
          </div>
        </Dialog>
      )}
      {ran !== null && (
        <div className="panel-result">
          {data !== undefined &&
            (renderData === undefined ? (
              <ResultView data={data} label={spec.title} />
            ) : (
              renderData(data)
            ))}
          <RunResult ran={ran} textFolded={data !== undefined} onReport={() => app.go("system")} />
          <div className="form-actions">
            {written !== null && (
              <button
                type="button"
                className="button button-quiet"
                onClick={() => void revealInFolder(written)}
              >
                Reveal in folder
              </button>
            )}
            {ran.output.length > 0 && (
              <button
                type="button"
                className="button button-quiet"
                onClick={() =>
                  void navigator.clipboard?.writeText(
                    ran.output.map((entry) => entry.text).join("\n"),
                  )
                }
              >
                Copy the text
              </button>
            )}
          </div>
        </div>
      )}
    </section>
  );
}

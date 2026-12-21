import type { FieldValues } from "@aa/core";
import { useState } from "react";
import { resultData } from "#src/engine/client.ts";
import { DropZone } from "#src/kit/DropZone.tsx";
import { GeneratedForm } from "#src/kit/Form.tsx";
import { RunResult } from "#src/kit/RunResult.tsx";
import { ResultView } from "#src/screens/ResultView.tsx";
import { useApp, useAppState } from "#src/shell/context.ts";
import type { Ran } from "#src/state/controller.ts";

/** The file types the engine reads, for the help under the drop zone. */
const SUPPORTED =
  "PDF, Word (DOCX), Excel (XLSX), CSV, Markdown, plain text, ZIP, email (EML and MSG) and images through OCR.";

/** Paths queued from drops and pickers: each once, in the order given. */
export const queued = (current: readonly string[], more: readonly string[]): string[] => [
  ...new Set([...current, ...more]),
];

/**
 * Add evidence (P14-T8): drop or pick files and folders, set the options of `aa ingest`, then run
 * it once for each path queued, as the CLI would. The app only passes paths: the engine reads
 * the originals, never moving or changing them. Stop keeps what is done; the next run resumes.
 */
export function IngestPanel({ onIngested }: { onIngested: () => void }) {
  const app = useApp();
  const spec = useAppState((state) => state.actions.find((action) => action.id === "ingest"));
  const busy = useAppState((state) => state.work !== null);
  const [paths, setPaths] = useState<readonly string[]>([]);
  const [runs, setRuns] = useState<readonly Ran[]>([]);
  if (spec === undefined) return null;
  const options = spec.fields.filter((field) => field.name !== "path");
  const ingest = async (values: FieldValues) => {
    const done: Ran[] = [];
    for (const path of paths) {
      const ran = await app.run("ingest", { ...values, path }, `Ingest ${path}`);
      done.push(ran);
      setRuns([...done]);
      if (ran.reply.errors.length > 0 || app.state.get().lastWorkFailed) break;
    }
    setPaths([]);
    onIngested();
  };
  return (
    <section className="panel" aria-label="Add evidence">
      <DropZone
        label="Add evidence"
        disabled={busy}
        onPaths={(more) => setPaths((p) => queued(p, more))}
      />
      <details className="help">
        <summary>Which files can be added?</summary>
        <p>{SUPPORTED} Hidden files and folders are left out unless you include them.</p>
      </details>
      {paths.length > 0 && (
        <>
          <h3 className="panel-title">Ready to add ({paths.length})</h3>
          <ul className="queue">
            {paths.map((path) => (
              <li key={path}>
                <code>{path}</code>{" "}
                <button
                  type="button"
                  className="button button-quiet"
                  onClick={() => setPaths((p) => p.filter((x) => x !== path))}
                >
                  Remove<span className="visually-hidden"> {path}</span>
                </button>
              </li>
            ))}
          </ul>
          <GeneratedForm
            fields={options}
            submitLabel="Add the evidence"
            busy={busy}
            onSubmit={(values) => void ingest(values)}
          />
        </>
      )}
      {runs.map((ran) => {
        const data = resultData(ran.reply, "ingest");
        return (
          <div key={ran.title} className="panel-result">
            <h3 className="panel-title">{ran.title}</h3>
            {data !== undefined && <ResultView data={data} label={ran.title} />}
            <RunResult
              ran={ran}
              textFolded={data !== undefined}
              onReport={() => app.go("system")}
            />
          </div>
        );
      })}
    </section>
  );
}

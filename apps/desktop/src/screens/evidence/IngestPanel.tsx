import type { FieldValues } from "@aa/core";
import { useEffect, useId, useState } from "react";
import { eventOf, resultData } from "#src/engine/client.ts";
import { Badge } from "#src/kit/Badge.tsx";
import { DropZone } from "#src/kit/DropZone.tsx";
import { GeneratedForm } from "#src/kit/Form.tsx";
import { Icon } from "#src/kit/icons.tsx";
import { RunResult } from "#src/kit/RunResult.tsx";
import {
  KIND_LOOK,
  parsePaths,
  type QueuedPath,
  queued,
  sendable,
  unchecked,
  withChecks,
} from "#src/screens/evidence/paths.ts";
import { ResultView } from "#src/screens/ResultView.tsx";
import { useApp, useAppState } from "#src/shell/context.ts";
import type { Ran } from "#src/state/controller.ts";

/** The file types the engine reads, for the help under the drop zone. */
const SUPPORTED =
  "PDF, Word (DOCX), Excel (XLSX), PowerPoint (PPTX), CSV, Markdown, plain text, ZIP archives, email (EML and MSG) and images through OCR.";

/** What the last run came to, in a line: how many paths were added. */
export const summaryOf = (runs: readonly Ran[], asked: number): string => {
  const added = runs.filter((ran) => ran.reply.errors.length === 0).length;
  const stopped = asked - runs.length;
  return [
    `Added ${added} of ${asked} ${asked === 1 ? "path" : "paths"}.`,
    runs.length - added === 1 ? "One could not be added: its error is below." : "",
    runs.length - added > 1
      ? `${runs.length - added} could not be added: the errors are below.`
      : "",
    stopped > 0 ? `${stopped} not started after it.` : "",
  ]
    .filter(Boolean)
    .join(" ");
};

/**
 * Add evidence (P14-T8, #257): drop or pick files, folders and ZIP archives, or type or paste
 * their paths, one per line. Each queued path shows what it is (folder, ZIP archive or file), as
 * the sidecar checks it with `aa ingest`'s own check; a path that is not there is flagged and not
 * sent. The options of `aa ingest` are shown with their hints from the start; then it runs once
 * for each path, as the CLI would, and says what came of it. The app only passes paths: the
 * engine reads the originals, never moving or changing them. Stop keeps what is done.
 */
export function IngestPanel({ onIngested }: { onIngested: () => void }) {
  const app = useApp();
  const id = useId();
  const spec = useAppState((state) => state.actions.find((action) => action.id === "ingest"));
  const busy = useAppState((state) => state.work !== null);
  const [typed, setTyped] = useState("");
  const [queue, setQueue] = useState<readonly QueuedPath[]>([]);
  const [runs, setRuns] = useState<readonly Ran[]>([]);
  const [asked, setAsked] = useState(0);
  const toCheck = unchecked(queue).join("\n");
  useEffect(() => {
    if (toCheck === "" || busy) return;
    void app.request({ request: "evidence.check", paths: toCheck.split("\n") }).then((reply) => {
      const checks = eventOf(reply, "evidenceChecks");
      if (checks !== undefined) setQueue((current) => withChecks(current, checks.items));
    });
  }, [app, busy, toCheck]);
  if (spec === undefined) return null;
  const options = spec.fields.filter((field) => field.name !== "path");
  const ready = sendable(queue);
  const addTyped = () => {
    const paths = parsePaths(typed);
    if (paths.length === 0) return;
    setQueue((current) => queued(current, paths));
    setTyped("");
  };
  const ingest = async (values: FieldValues) => {
    const paths = sendable(queue);
    setAsked(paths.length);
    const done: Ran[] = [];
    setRuns([]);
    for (const path of paths) {
      const ran = await app.run("ingest", { ...values, path }, `Ingest ${path}`);
      done.push(ran);
      setRuns([...done]);
      if (ran.reply.errors.length > 0 || app.state.get().lastWorkFailed) break;
    }
    setQueue([]);
    onIngested();
  };
  return (
    <section className="panel" aria-label="Add evidence">
      <DropZone
        label="Add evidence"
        disabled={busy}
        onPaths={(more) => setQueue((current) => queued(current, more))}
      />
      <div className="field ingest-paths">
        <label htmlFor={`${id}-paths`} className="field-label">
          Or type or paste paths
        </label>
        <span className="field-row">
          <textarea
            id={`${id}-paths`}
            rows={2}
            value={typed}
            aria-describedby={`${id}-paths-hint`}
            placeholder={"C:\\Evidence\\Policies\n/home/me/evidence/upload.zip"}
            onChange={(e) => setTyped(e.target.value)}
            onKeyDown={(event) => {
              if (event.key === "Enter" && !event.shiftKey) {
                event.preventDefault();
                addTyped();
              }
            }}
          />
          <button type="button" className="button button-quiet" disabled={busy} onClick={addTyped}>
            <Icon name="add" />
            Add<span className="visually-hidden"> the typed paths</span>
          </button>
        </span>
        <span id={`${id}-paths-hint`} className="field-hint">
          One path per line: a file, a folder or a ZIP archive. Quotes around a path are removed.
          Enter or Add puts them in the list; Shift and Enter starts a new line.
        </span>
      </div>
      <details className="help">
        <summary>Which files can be added?</summary>
        <p>{SUPPORTED} Hidden files and folders are left out unless you include them.</p>
      </details>
      {queue.length > 0 && (
        <>
          <h3 className="panel-title">
            Ready to add ({ready.length} of {queue.length})
          </h3>
          <ul className="queue" aria-label="Paths to add">
            {queue.map((item) => {
              const look = KIND_LOOK[item.kind ?? "checking"];
              const bad = item.kind === "missing" || item.kind === "unreadable";
              return (
                <li key={item.path} className={bad ? "queue-item is-problem" : "queue-item"}>
                  <Icon name={look.icon} />
                  <code>{item.path}</code>{" "}
                  <Badge tone={bad ? "danger" : item.kind === undefined ? "neutral" : "info"}>
                    {look.words}
                  </Badge>{" "}
                  <button
                    type="button"
                    className="button button-quiet"
                    onClick={() => setQueue((q) => q.filter((x) => x.path !== item.path))}
                  >
                    Remove<span className="visually-hidden"> {item.path}</span>
                  </button>
                </li>
              );
            })}
          </ul>
        </>
      )}
      <h3 className="panel-title">How to add them</h3>
      <GeneratedForm
        fields={options}
        submitLabel="Add the evidence"
        busy={busy || ready.length === 0}
        onSubmit={(values) => void ingest(values)}
      />
      {ready.length === 0 && (
        <p className="field-hint">Drop, pick or type at least one path that exists first.</p>
      )}
      {runs.length > 0 && (
        <div className="panel-result" aria-live="polite">
          <p className="lead">{summaryOf(runs, asked)}</p>
          {runs.map((ran) => {
            const data = resultData(ran.reply, "ingest");
            return (
              <div key={ran.title}>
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
        </div>
      )}
    </section>
  );
}

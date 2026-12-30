import type { FieldValues } from "@aa/core";
import { useEffect, useId, useMemo, useRef, useState } from "react";
import { eventOf, resultData } from "#src/engine/client.ts";
import { Badge } from "#src/kit/Badge.tsx";
import { DropZone } from "#src/kit/DropZone.tsx";
import { GeneratedForm } from "#src/kit/Form.tsx";
import { Icon } from "#src/kit/icons.tsx";
import { RunResult } from "#src/kit/RunResult.tsx";
import {
  checkBatches,
  KIND_LOOK,
  parsePaths,
  type QueuedPath,
  queued,
  sendable,
  unchecked,
  withChecks,
  withKind,
  withTooLong,
} from "#src/screens/evidence/paths.ts";
import { ResultView } from "#src/screens/ResultView.tsx";
import { useApp, useAppState, useBlocked } from "#src/shell/context.ts";
import type { Ran } from "#src/state/controller.ts";
import { Button } from "#src/ui/button.tsx";
import { Textarea } from "#src/ui/input.tsx";

/** The kinds of path that are sent; any other checked kind is flagged. */
const SENDABLE_KINDS: ReadonlySet<string> = new Set(["folder", "zip", "file"]);

/** The file types the engine reads, for the help under the drop zone. */
const SUPPORTED =
  "PDF, Word (DOCX), Excel (XLSX), PowerPoint (PPTX), CSV, Markdown, plain text, ZIP archives, email (EML and MSG) and images through OCR.";

/** One path's ingest: the run, and whether its work ended failed (an error the reply lacks). */
export interface IngestRun extends Ran {
  readonly path: string;
  readonly failed: boolean;
}

/** Whether a path's ingest finished: no error in the reply, and its work did not fail. */
export const wasAdded = (run: IngestRun): boolean => run.reply.errors.length === 0 && !run.failed;

/** What the last run came to, in a line: how many paths were added. */
export const summaryOf = (runs: readonly IngestRun[], asked: number): string => {
  const added = runs.filter(wasAdded).length;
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
  const blocked = useBlocked({ request: "runAction", actionId: "ingest" });
  const [typed, setTyped] = useState("");
  const [queue, setQueue] = useState<readonly QueuedPath[]>([]);
  const [runs, setRuns] = useState<readonly IngestRun[]>([]);
  const [asked, setAsked] = useState(0);
  // A key that keeps each path whole (a POSIX name may hold a newline), for the effect below.
  const toCheckKey = JSON.stringify(unchecked(queue));
  const toCheck = useMemo(() => JSON.parse(toCheckKey) as string[], [toCheckKey]);
  const checking = useRef(new Set<string>());
  useEffect(() => {
    if (toCheck.length === 0) return;
    // A path the sidecar would refuse must not hold back the others: it is marked here instead.
    setQueue((current) => withTooLong(current));
    const fresh = toCheck.filter((path) => !checking.current.has(path));
    for (const batch of checkBatches(fresh)) {
      for (const path of batch) checking.current.add(path);
      const settle = (apply: (current: readonly QueuedPath[]) => QueuedPath[]) => {
        for (const path of batch) checking.current.delete(path);
        // Any path of the batch the reply did not name leaves "Checking" too.
        setQueue((current) => withKind(apply(current), batch, "unchecked"));
      };
      void app.request({ request: "evidence.check", paths: batch }).then(
        (reply) => {
          const checks = eventOf(reply, "evidenceChecks");
          settle((current) =>
            checks === undefined ? [...current] : withChecks(current, checks.items),
          );
        },
        () => settle((current) => [...current]),
      );
    }
  }, [app, toCheck]);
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
    const done: IngestRun[] = [];
    setRuns([]);
    for (const path of paths) {
      const ran = await app.run("ingest", { ...values, path }, `Ingest ${path}`);
      const run = { ...ran, path, failed: eventOf(ran.reply, "workEnded")?.failed === true };
      done.push(run);
      setRuns([...done]);
      if (!wasAdded(run)) break;
    }
    // Only the paths added leave the list: a failed one, those not started after it, those still
    // being checked and any added meanwhile stay, to be tried again or removed.
    const added = new Set(done.filter(wasAdded).map((run) => run.path));
    setQueue((current) => current.filter((item) => !added.has(item.path)));
    // The assessor may be on another screen by now (#302).
    if (done.every(wasAdded)) app.notify(summaryOf(done, paths.length), "success");
    onIngested();
  };
  return (
    <section className="panel" aria-label="Add evidence">
      <DropZone
        label="Add evidence"
        onPaths={(more) => setQueue((current) => queued(current, more))}
      />
      <details className="help">
        <summary>Type or paste paths instead</summary>
        <div className="field ingest-paths">
          <label htmlFor={`${id}-paths`} className="field-label">
            Paths to add
          </label>
          <span className="field-row">
            <Textarea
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
            <Button variant="secondary" onClick={addTyped}>
              <Icon name="add" />
              Add<span className="visually-hidden"> the typed paths</span>
            </Button>
          </span>
          <span id={`${id}-paths-hint`} className="field-hint">
            One path per line: a file, a folder or a ZIP archive. Quotes around a path are removed.
            Enter or Add puts them in the list; Shift and Enter starts a new line.
          </span>
        </div>
      </details>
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
              const bad = item.kind !== undefined && !SENDABLE_KINDS.has(item.kind);
              return (
                <li key={item.path} className={bad ? "queue-item is-problem" : "queue-item"}>
                  <Icon name={look.icon} />
                  <code>{item.path}</code>{" "}
                  <Badge tone={bad ? "danger" : item.kind === undefined ? "neutral" : "info"}>
                    {look.words}
                  </Badge>{" "}
                  <Button
                    variant="secondary"
                    onClick={() => setQueue((q) => q.filter((x) => x.path !== item.path))}
                  >
                    Remove<span className="visually-hidden"> {item.path}</span>
                  </Button>
                </li>
              );
            })}
          </ul>
        </>
      )}
      <GeneratedForm
        fields={options}
        submitLabel="Add the evidence"
        busy={ready.length === 0}
        blocked={() => blocked}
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

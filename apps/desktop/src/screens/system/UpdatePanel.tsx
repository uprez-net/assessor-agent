import { type GuiEventOf, type ReleaseNotes, sizeText, type UpdateReport } from "@aa/core";
import { useId, useState } from "react";
import { BlockedNote } from "#src/kit/BlockedNote.tsx";
import { ErrorBanner } from "#src/kit/Feedback.tsx";
import { Icon } from "#src/kit/icons.tsx";
import { type NotesBlock, notesBlocks } from "#src/screens/system/release-notes.ts";
import { useApp, useBlocked, useUi } from "#src/shell/context.ts";
import { Button } from "#src/ui/button.tsx";

function Block({ block }: { block: NotesBlock }) {
  if (block.kind === "list") {
    return (
      <ul>
        {block.items.map((item) => (
          <li key={item}>{item}</li>
        ))}
      </ul>
    );
  }
  return block.kind === "heading" ? <h3>{block.text}</h3> : <p>{block.text}</p>;
}

/** What changed in one release: its changelog, open for the newest one. */
function Release({ release, open }: { release: ReleaseNotes; open: boolean }) {
  return (
    <details className="release" open={open}>
      <summary className="release-title">
        Version {release.version}
        {release.publishedAt !== undefined && `, ${release.publishedAt.slice(0, 10)}`}
      </summary>
      {release.notes === "" && <p>No notes.</p>}
      {notesBlocks(release.notes).map((block, index) => (
        // biome-ignore lint/suspicious/noArrayIndexKey: the blocks of a published changelog never move
        <Block key={index} block={block} />
      ))}
    </details>
  );
}

/** Where the check stands, in a sentence. */
function standing({
  status,
  current,
  latest,
  installer,
  downloadBytes,
  outcome,
}: UpdateReport): string {
  if (outcome !== undefined) return `Version ${latest} is installed. Open the app again to use it.`;
  if (status === "current") return `Version ${current} is the newest.`;
  const newer = `Version ${latest} is out; this is ${current}.`;
  if (status === "pending") return `${newer} Its installers are not attached yet; try again later.`;
  return installer === null
    ? `${newer} This copy was not put here by an installer, so get the new version from the release page.`
    : `${newer} The download is ${sizeText(downloadBytes)}.`;
}

/**
 * Updates (decision 0014): asks GitHub only when the button is pressed (or at start, when Settings
 * says so), shows what changed in every release since this one, and installs on a yes.
 */
export function UpdatePanel() {
  const app = useApp();
  const id = useId();
  const report = useUi((ui) => ui.update);
  const blocked = useBlocked({ request: "runAction", actionId: "update" });
  const [checking, setChecking] = useState(false);
  const [errors, setErrors] = useState<readonly GuiEventOf<"error">[]>([]);
  const check = async () => {
    setChecking(true);
    setErrors((await app.checkUpdates()).errors);
    setChecking(false);
  };
  const install = async () => {
    setErrors([]);
    setErrors((await app.run("update", {})).reply.errors);
  };
  const installable =
    report?.status === "available" && report.installer !== null && report.outcome === undefined;
  return (
    <section className="panel" aria-labelledby={id}>
      <h2 id={id} className="panel-title">
        Updates
      </h2>
      <p className="panel-intro">
        Asks the project's GitHub releases for a newer version. Nothing about you, this computer or
        an engagement is sent. You see what changed, then choose whether to install it.
      </p>
      {errors.map((error) => (
        <ErrorBanner key={`${error.code}:${error.message}`} error={error} />
      ))}
      <div aria-live="polite">{report !== null && <p>{standing(report)}</p>}</div>
      {report !== null && report.releases.length > 0 && (
        <div className="releases">
          {report.releases.map((release, index) => (
            <Release key={release.version} release={release} open={index === 0} />
          ))}
          <p className="field-hint">
            Release page: <code>{report.page}</code>
          </p>
        </div>
      )}
      <div className="form-actions">
        {installable && (
          <Button disabled={blocked !== null} onClick={() => void install()}>
            <Icon name="download" />
            Update to {report.latest}
          </Button>
        )}
        <Button variant="secondary" disabled={checking} onClick={() => void check()}>
          <Icon name="refresh" />
          {checking ? "Checking…" : "Check for updates"}
        </Button>
      </div>
      {installable && <BlockedNote blocked={blocked} />}
    </section>
  );
}

import { CONNECTOR_INFO, type ImportReport, type IngestFailure } from "@aa/core";
import { renderIngestText } from "#src/ingest/render.ts";

/** What to do about documents an import left out, by reason. */
const LEFT_OUT_ADVICE: Partial<Record<IngestFailure, string>> = {
  holds_secret:
    "Documents marked holds_secret were left out: they are not plain text, so the secret could not be masked. Ask the client for clean copies.",
  not_checked:
    "Documents marked not_checked were left out: not all of their text could be read, so they could not be checked for secrets. Look at them yourself, then add them as files.",
  in_git_lfs:
    "Documents marked in_git_lfs were left out: the repository holds only a pointer to them. Ask the client for the files.",
  rate_limited:
    "Documents marked rate_limited were left out: the provider kept saying to slow down. Import again later.",
  no_access:
    "Documents marked no_access were left out: the key may not read them, or the client does not use that service. Ask for read access if it is in scope, then import again.",
};

/** An import's result: how the collection went, then what the ingest did, as `aa ingest` says it. */
export function renderImportText({ collection, ingest, stoppedBy }: ImportReport): string {
  const { connector, source, version, complete, masked } = collection;
  const lines = [
    `Imported from ${CONNECTOR_INFO[connector].name}: ${source} at ${connector === "github" ? `commit ${version.slice(0, 12)}` : version}.\n`,
  ];
  if (!complete) {
    const why = stoppedBy === undefined ? "It was stopped" : stoppedBy.message;
    lines.push(`${why}. What was read is kept and marked partial; import again for the rest.\n`);
  }
  if (masked > 0) {
    lines.push(
      `${masked} ${masked === 1 ? "value that looks" : "values that look"} like a secret ${masked === 1 ? "was" : "were"} masked before storage. Tell the client: a secret that was readable there should be replaced.\n`,
    );
  }
  const reasons = new Set(ingest.problems.map(({ reason }) => reason));
  for (const [reason, advice] of Object.entries(LEFT_OUT_ADVICE)) {
    if (reasons.has(reason as IngestFailure)) lines.push(`${advice}\n`);
  }
  return `${lines.join("")}${renderIngestText(ingest)}`;
}

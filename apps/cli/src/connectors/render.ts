import { CONNECTOR_INFO, type ImportReport } from "@aa/core";
import { renderIngestText } from "#src/ingest/render.ts";

/** An import's result: how the collection went, then what the ingest did, as `aa ingest` says it. */
export function renderImportText({ collection, ingest, stoppedBy }: ImportReport): string {
  const { connector, source, version, complete, masked } = collection;
  const lines = [
    `Imported from ${CONNECTOR_INFO[connector].name}: ${source} at commit ${version.slice(0, 12)}.\n`,
  ];
  if (!complete) {
    const why = stoppedBy === undefined ? "It was stopped" : stoppedBy.message;
    lines.push(`${why}. What was read is kept and marked partial; import again for the rest.\n`);
  }
  if (masked > 0) {
    lines.push(
      `${masked} ${masked === 1 ? "value that looks" : "values that look"} like a secret ${masked === 1 ? "was" : "were"} masked before storage. Tell the client: a secret in a repository should be replaced.\n`,
    );
  }
  if (ingest.problems.some(({ reason }) => reason === "holds_secret")) {
    lines.push(
      "Documents marked holds_secret were left out: they are not plain text, so the secret could not be masked. Ask the client for clean copies.\n",
    );
  }
  return `${lines.join("")}${renderIngestText(ingest)}`;
}

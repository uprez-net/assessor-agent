import {
  type IngestProblem,
  type IngestReport,
  KEYWORD_ONLY,
  KeywordOnlyReason,
  MB,
  quotedName,
} from "@aa/core";

const row = (label: string, value: string): string => `  ${label.padEnd(12)}${value}\n`;

const count = (n: number, one: string, many = `${one}s`) => `${n} ${n === 1 ? one : many}`;

/** Files and folders the run left out, which running it again tries again. */
export const notStored = (report: IngestReport): number =>
  report.problems.filter((problem) => problem.status === "not_stored").length;

/** Bytes in decimal megabytes, as the spec writes its limits. */
const megabytes = (bytes: number) => `${(bytes / MB).toFixed(1)} MB`;

const PROBLEM: Record<IngestProblem["status"], string> = {
  failed: "no text",
  needs_ocr: "needs OCR",
  not_stored: "not stored",
};

/** The one line saying why the new chunks were not all embedded, and when they will be. */
function notEmbeddedLine(why: NonNullable<IngestReport["notEmbedded"]>): string {
  if (why === "requested")
    return "Not embedded now (--no-embed): the first search embeds the new chunks.";
  if (why === "stopped")
    return "Not all embedded: the run was stopped. The next search embeds the rest.";
  const reason = KeywordOnlyReason.safeParse(why);
  return reason.success
    ? `Not all embedded: ${KEYWORD_ONLY[reason.data]}. The next search tries again.`
    : `Not all embedded: the embedding step failed (${why}). The evidence is stored; the next search tries again.`;
}

/** One problem line: what went wrong, then the path, quoted so its name cannot break the line. */
const problemLine = (problem: IngestProblem) => {
  const status = problem.folder === true ? "folder not read" : PROBLEM[problem.status];
  const what = problem.reason === undefined ? status : `${status} (${problem.reason})`;
  return `  ${what.padEnd(34)}${quotedName(problem.path)}\n`;
};

/** "1 file needs a look", "2 files and 1 folder need a look". */
function lookHeading(problems: readonly IngestProblem[]): string {
  const folders = problems.filter((problem) => problem.folder === true).length;
  const files = problems.length - folders;
  const parts = [
    ...(files > 0 ? [count(files, "file")] : []),
    ...(folders > 0 ? [count(folders, "folder")] : []),
  ];
  return `${parts.join(" and ")} ${problems.length === 1 ? "needs" : "need"} a look:`;
}

/**
 * `aa ingest`: what the run found, stored and left, then each file that gave no text or was not
 * stored, and each folder that could not be read. File names are shown only there, each quoted
 * and escaped (#89); text never is.
 */
export function renderIngestText(report: IngestReport): string {
  const { hidden, symlink, special } = report.skipped;
  const skipped = hidden + symlink + special;
  const lines = [
    `Evidence ingested into engagement ${report.engagementId}, labelled ${report.label}.\n`,
    row(
      "found",
      `${count(report.found, "file")}${skipped === 0 ? "" : `; skipped ${hidden} hidden, ${symlink} links, ${special} other`}`,
    ),
    row(
      "stored",
      `${report.stored} (${megabytes(report.bytes)}, ${count(report.chunks, "chunk")})`,
    ),
    row("unchanged", `${report.unchanged} already stored`),
  ];
  if (report.embedded !== undefined) {
    lines.push(row("embedded", `${count(report.embedded, "chunk")} for search by meaning`));
  }
  if (report.discarded > 0) {
    lines.push(
      row("discarded", `${count(report.discarded, "copy", "copies")} left by an interrupted run`),
    );
  }
  if (report.problems.length > 0) {
    lines.push(`\n${lookHeading(report.problems)}\n`, ...report.problems.map(problemLine));
  }
  if (report.notEmbedded !== undefined) lines.push(`\n${notEmbeddedLine(report.notEmbedded)}\n`);
  if (report.notIndexed !== undefined) {
    lines.push(
      `\nThe evidence is stored, but the keyword index was not updated (${report.notIndexed}). The next aa search indexes the new chunks.\n`,
    );
  }
  if (!report.complete) {
    lines.push("\nStopped before the last file. Run the same aa ingest again to carry on.\n");
  } else if (notStored(report) > 0) {
    lines.push("\nWhat was not stored is tried again when the same aa ingest runs again.\n");
  }
  return lines.join("");
}

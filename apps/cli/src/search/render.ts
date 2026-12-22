import { evidenceLocationText, KEYWORD_ONLY, type SearchReport } from "@aa/core";

const BACKEND = { fts5: "FTS5 index", postings: "postings index" } as const;

/**
 * `aa search`: which legs ran (and, for keyword only, why: the spec asks the output to say so),
 * then each hit with its file (quoted and escaped), where in it, its score and a one-line excerpt
 * (already made safe for a terminal by `excerptOf`).
 */
export function renderSearchText(report: SearchReport): string {
  const legs =
    report.keywordOnly === undefined
      ? "hybrid search, keyword and vector"
      : KEYWORD_ONLY[report.keywordOnly];
  const count = report.hits.length;
  const lines = [
    `${count === 0 ? "No" : count} ${count === 1 ? "hit" : "hits"} in engagement ${report.engagementId} (${legs}; ${BACKEND[report.backend]}, ${report.match === "all" ? "all words" : "any word"}).\n`,
  ];
  if (report.indexed > 0) lines.push(`Indexed ${report.indexed} new chunks first.\n`);
  if (report.embedded > 0) lines.push(`Embedded ${report.embedded} new chunks first.\n`);
  report.hits.forEach((hit, index) => {
    lines.push(
      `\n${String(index + 1).padStart(3)}. ${evidenceLocationText(hit)}  (score ${hit.score.toPrecision(3)})\n`,
    );
    lines.push(`     ${hit.excerpt}\n`);
    for (const excerpt of hit.moreExcerpts ?? []) lines.push(`     ${excerpt}\n`);
  });
  return lines.join("");
}

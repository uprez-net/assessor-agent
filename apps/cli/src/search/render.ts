import { evidenceLocationText, type KeywordOnlyReason, type SearchReport } from "@aa/core";

const BACKEND = { fts5: "FTS5 index", postings: "postings index" } as const;

/** Why the keyword leg ran alone, as the spec asks the output to say. */
export const KEYWORD_ONLY: Readonly<Record<KeywordOnlyReason, string>> = {
  requested: "keyword search only, as --keyword-only asked",
  not_configured:
    "keyword search only, no embedding model configured (aa model set --role embeddings)",
  model_unavailable: "keyword search only, the embedding model could not be reached",
  index_mismatch:
    "keyword search only, the vector index was built with another embedding model or profile, or before v0.5.0: run aa index rebuild (in the app, Rebuild the search index) to search by meaning again",
  model_setup_failed:
    "keyword search only, the embedding model could not be set up (its API key was not found; aa model test says more)",
};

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

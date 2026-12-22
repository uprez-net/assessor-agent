import {
  KEYWORD_ONLY,
  type MemoryDeleteReport,
  type MemoryItem,
  type MemoryItemReport,
  type MemoryListReport,
  type MemorySearchReport,
  type TextSpan,
} from "@aa/core";
import { excerptOf } from "@aa/search";

/**
 * One item: its id, kind, controls and when it last changed, then a one-line excerpt of its text
 * (made safe for a terminal by `excerptOf`; `--json` has the whole text). Client text: for the
 * assessor's screen only.
 */
function itemLines(item: MemoryItem, span?: TextSpan, score?: number): string {
  const controls = item.ismIds.length === 0 ? "no controls" : item.ismIds.join(", ");
  const decided =
    item.decision === undefined ? "" : ` ${item.decision.action}: ${item.decision.outcome};`;
  const scored = score === undefined ? "" : `  (score ${score.toPrecision(3)})`;
  return `${item.id}  ${item.kind};${decided} ${controls}; updated ${item.updatedAt}${scored}\n     ${excerptOf(item.text, span)}\n`;
}

export const renderAddText = (report: MemoryItemReport): string =>
  `Added to the memory of engagement ${report.engagementId}:\n${itemLines(report.item)}`;

export const renderEditText = (report: MemoryItemReport): string =>
  `Edited in the memory of engagement ${report.engagementId} (revision ${report.item.revision}):\n${itemLines(report.item)}`;

export const renderDeleteText = (report: MemoryDeleteReport): string =>
  `Deleted ${report.kind} ${report.id} from the memory of engagement ${report.engagementId}.\n`;

const counted = (count: number, one: string, many: string) =>
  `${count === 0 ? "No" : count} ${count === 1 ? one : many}`;

export function renderListText(report: MemoryListReport): string {
  const head = `${counted(report.items.length, "item", "items")} in the memory of engagement ${report.engagementId}.\n`;
  return [head, ...report.items.map((item) => `\n${itemLines(item)}`)].join("");
}

/** `aa memory search`: which legs ran (and why keyword alone), then each hit and its excerpt. */
export function renderMemorySearchText(report: MemorySearchReport): string {
  const legs =
    report.keywordOnly === undefined
      ? "hybrid search, keyword and vector"
      : KEYWORD_ONLY[report.keywordOnly];
  // all/any is the keyword leg's rule: the vector leg ranks every item by meaning.
  const words = `${report.match === "all" ? "all words" : "any word"}${report.keywordOnly === undefined ? " for keyword matches" : ""}`;
  const lines = [
    `${counted(report.hits.length, "hit", "hits")} in the memory of engagement ${report.engagementId} (${legs}; ${words}).\n`,
  ];
  if (report.embedded > 0) lines.push(`Embedded ${report.embedded} new or edited items first.\n`);
  for (const hit of report.hits) lines.push(`\n${itemLines(hit.item, hit.spans[0], hit.score)}`);
  return lines.join("");
}

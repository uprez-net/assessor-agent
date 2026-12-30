import { CONNECTOR_INFO, type CollectionReport, type IngestProblem, quotedName } from "@aa/core";
import type { CollectionPlan } from "#src/connectors/collect.ts";

/** One file as a list item: its path quoted, since a repository can name a file anything. */
const item = (path: string, note: string) => `- ${quotedName(path)}: ${note}`;

/**
 * The record of one collection, stored beside what it collected (decision 0015): what was asked
 * for, from where and in which version, and what was cut short, masked or left out, so partial
 * evidence is never taken for the whole.
 */
export function collectionRecord(
  collection: CollectionReport,
  { about, facts, documents }: CollectionPlan,
  problems: readonly IngestProblem[],
): string {
  const { connector, complete, stored, unchanged, notStored, masked, proxy } = collection;
  return [
    `# Collection record: ${CONNECTOR_INFO[connector].name}`,
    "",
    `Written by Assessor Agent. ${about}`,
    "",
    `- Collected from: ${collection.source}`,
    ...facts.map((fact) => `- ${fact}`),
    `- Started: ${collection.startedAt}`,
    `- Complete: ${complete ? "yes" : "no, it ended before its last document"}`,
    `- Documents asked for: ${documents.length}`,
    `- Stored: ${stored}`,
    `- Already stored, unchanged: ${unchanged}`,
    `- Not stored: ${notStored.length}`,
    `- Values masked because they looked like secrets: ${masked}`,
    `- Proxy: ${proxy ?? "none"}`,
    "",
    "## Documents asked for",
    "",
    ...documents.map(({ path, note }) => item(path, note())),
    ...(problems.length === 0 ? [] : ["", "## Needs a look", ""]),
    ...problems.map(({ path, status, reason }) =>
      item(path, `${status}${reason === undefined ? "" : ` (${reason})`}`),
    ),
    "",
  ].join("\n");
}

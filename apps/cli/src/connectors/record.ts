import { type CollectionReport, type IngestProblem, quotedName } from "@aa/core";
import type { RepositoryChoice } from "#src/connectors/collect.ts";

/** One file as a list item: its path quoted, since a repository can name a file anything. */
const item = (path: string, note: string) => `- ${quotedName(path)}: ${note}`;

/**
 * The record of one collection, stored beside what it collected (decision 0015): what was asked
 * for, from where and at which commit, and what was cut short, masked or left out, so partial
 * evidence is never taken for the whole.
 */
export function collectionRecord(
  collection: CollectionReport,
  { snapshot, files }: RepositoryChoice,
  problems: readonly IngestProblem[],
): string {
  const { complete, stored, unchanged, notStored, masked, proxy } = collection;
  const facts = [
    `- Collected from: ${collection.source}`,
    `- Branch: ${quotedName(snapshot.branch)}`,
    `- Commit: ${collection.version}`,
    `- Started: ${collection.startedAt}`,
    `- Complete: ${complete ? "yes" : "no, it ended before its last document"}`,
    `- Documents asked for: ${files.length}`,
    `- Stored: ${stored}`,
    `- Already stored, unchanged: ${unchanged}`,
    `- Not stored: ${notStored.length}`,
    `- Values masked because they looked like secrets: ${masked}`,
    `- Proxy: ${proxy ?? "none"}`,
  ];
  if (snapshot.truncated) {
    facts.push("- GitHub listed only part of this repository, because it has too many files.");
  }
  return [
    "# Collection record: GitHub",
    "",
    "Written by Assessor Agent. Source code was not collected, only the documents below.",
    "",
    ...facts,
    "",
    "## Documents asked for",
    "",
    ...files.map(({ path, blob }) => item(path, `GitHub blob ${blob}`)),
    ...(problems.length === 0 ? [] : ["", "## Needs a look", ""]),
    ...problems.map(({ path, status, reason }) =>
      item(path, `${status}${reason === undefined ? "" : ` (${reason})`}`),
    ),
    "",
  ].join("\n");
}

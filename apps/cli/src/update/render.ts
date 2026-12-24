import type { ReleaseNotes, UpdateReport } from "@aa/core";
import type { UpdateOutcome } from "#src/update/flow.ts";

const headline = ({ status, latest, current }: UpdateReport): string => {
  if (status === "current") return `Version ${current} is the newest.`;
  const newest = `Version ${latest} is out; this is ${current}.`;
  return status === "available"
    ? newest
    : `${newest} Its installers are not attached to the release yet; try again later.`;
};

const release = ({ version, publishedAt, notes }: ReleaseNotes): string => {
  const title = publishedAt === undefined ? version : `${version} (${publishedAt.slice(0, 10)})`;
  return `${title}\n${"-".repeat(title.length)}\n${notes === "" ? "No notes." : notes}\n`;
};

/** What `aa update` found: the versions, then what changed in each release since this one. */
export function renderUpdateText(report: UpdateReport): string {
  if (report.releases.length === 0) return `${headline(report)}\n`;
  return [
    `${headline(report)}\n`,
    "What changed:\n",
    ...report.releases.map(release),
    `Release page: ${report.page}\n`,
  ].join("\n");
}

/** How an update ended, in one line. */
export const outcomeText = (version: string, outcome: UpdateOutcome): string =>
  outcome === "installed"
    ? `Version ${version} is installed. Start aa again to use it.`
    : `The installer for version ${version} is running; it finishes once aa has closed.`;

/** The one-line notice of the opt-in check at start. */
export const updateNotice = ({ latest, current }: UpdateReport): string =>
  `Version ${latest} is available (this is ${current}). Type /update to see what changed.`;

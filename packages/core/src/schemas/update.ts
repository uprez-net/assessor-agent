import { z } from "zod";
import { ProductVersion } from "#src/constants.ts";
import { InstallerFormat } from "#src/release-files.ts";
import { Count, IsoInstant } from "#src/schemas/records.ts";

/** The version of a published release: `x.y.z`, never a pre-release (decision 0014). */
export const ReleasedVersion = z.string().regex(/^\d{1,4}\.\d{1,4}\.\d{1,4}$/);
export type ReleasedVersion = z.infer<typeof ReleasedVersion>;

/** The most of one release's notes kept, in UTF-16 code units; the rest is cut. */
export const MAX_RELEASE_NOTES = 20_000;
/** The most releases an update report lists. */
export const MAX_LISTED_RELEASES = 30;

/** What changed in one release: its changelog file, as its GitHub release shows it. */
export const ReleaseNotes = z.strictObject({
  version: ReleasedVersion,
  publishedAt: IsoInstant.optional(),
  /** Markdown, from GitHub: shown as text only, never as HTML or a link. */
  notes: z.string().max(MAX_RELEASE_NOTES),
});
export type ReleaseNotes = z.infer<typeof ReleaseNotes>;

/**
 * `current`: nothing newer. `available`: `latest` can be installed now. `pending`: a newer release
 * is out, but its signed files are not attached yet.
 */
export const UpdateStatus = z.enum(["current", "available", "pending"]);
export type UpdateStatus = z.infer<typeof UpdateStatus>;

/** `aa update --check --json`: this version, the newest one, and what changed in between. */
export const UpdateReport = z.strictObject({
  current: ProductVersion,
  status: UpdateStatus,
  latest: ReleasedVersion.nullable(),
  /** Every release after `current`, up to `latest`, newest first. */
  releases: z.array(ReleaseNotes).max(MAX_LISTED_RELEASES),
  /** The installer `aa update` runs here; null when this copy came from an archive or source. */
  installer: InstallerFormat.nullable(),
  downloadBytes: Count,
  /** The release page, for installing by hand. */
  page: z.url(),
  /** Set once an update ran: finished, or started and going on after `aa` ends (Windows). */
  outcome: z.enum(["installed", "started"]).optional(),
});
export type UpdateReport = z.infer<typeof UpdateReport>;

const numbersOf = (version: string): number[] =>
  (version.split("-")[0] ?? "").split(".").map(Number);

/** Orders two versions; a pre-release (`0.7.0-rc.1`) comes before its release. */
export function compareVersions(a: ProductVersion, b: ProductVersion): number {
  const [left, right] = [numbersOf(a), numbersOf(b)];
  for (const [index, part] of left.entries()) {
    const difference = part - (right[index] ?? 0);
    if (difference !== 0) return difference;
  }
  return Number(b.includes("-")) - Number(a.includes("-"));
}

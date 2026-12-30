import {
  aaError,
  compareVersions,
  err,
  IsoInstant,
  MAX_LISTED_RELEASES,
  MAX_RELEASE_NOTES,
  MiB,
  ok,
  type PublishedRelease,
  ReleasedVersion,
  type ReleaseSource,
  type Result,
  terminalText,
} from "@aa/core";
import { z } from "zod";
import { GITHUB, type GithubSites, releaseGet } from "#src/releases/sites.ts";

/** The most the list of releases may weigh; thirty releases are about half a MiB. */
const MAX_LIST_BYTES = 8 * MiB;

const BAD_LIST = aaError("INTERNAL_UPDATE_FAILED", "GitHub's list of releases could not be read");
const NONE_FINISHED = aaError(
  "INTERNAL_UPDATE_FAILED",
  "GitHub's newest releases are all drafts or pre-releases; look for a newer version on the project's releases page",
);

/** The fields used of a release as GitHub lists it; the rest is dropped. */
const GithubRelease = z.object({
  tag_name: z.string(),
  draft: z.boolean(),
  prerelease: z.boolean(),
  published_at: z.string().nullish(),
  body: z.string().nullish(),
  assets: z.array(z.object({ name: z.string(), size: z.int().nonnegative(), state: z.string() })),
});

/** One listed release, or null for a draft, a pre-release or a tag that is no version. */
function publishedOf(listed: z.infer<typeof GithubRelease>): PublishedRelease | null {
  const version = ReleasedVersion.safeParse(listed.tag_name.replace(/^v/, ""));
  if (listed.draft || listed.prerelease || !version.success) return null;
  const publishedAt = IsoInstant.safeParse(listed.published_at);
  return {
    version: version.data,
    ...(publishedAt.success && { publishedAt: publishedAt.data }),
    notes: terminalText((listed.body ?? "").replaceAll("\r\n", "\n"))
      .trim()
      .slice(0, MAX_RELEASE_NOTES),
    files: new Map(
      listed.assets.flatMap(({ name, size, state }) =>
        state === "uploaded" ? [[name, size] as const] : [],
      ),
    ),
  };
}

/**
 * The published releases in GitHub's answer, newest version first. A full page with none is an
 * error: an older page may hold one, so "no newer version" would be a guess.
 */
export function releasesOf(text: string): Result<PublishedRelease[]> {
  let json: unknown;
  try {
    json = JSON.parse(text);
  } catch {
    return err(BAD_LIST);
  }
  const parsed = z.array(GithubRelease).max(MAX_LISTED_RELEASES).safeParse(json);
  if (!parsed.success) return err(BAD_LIST);
  const published = parsed.data.flatMap((listed) => publishedOf(listed) ?? []);
  if (published.length === 0 && parsed.data.length === MAX_LISTED_RELEASES) {
    return err(NONE_FINISHED);
  }
  return ok(published.sort((a, b) => compareVersions(b.version, a.version)));
}

/** The project's releases on GitHub (decision 0014): asked only when the user asks. */
export function githubReleases(sites: GithubSites = GITHUB, silenceMs?: number): ReleaseSource {
  return {
    async list(signal) {
      const decoder = new TextDecoder();
      let text = "";
      const fetched = await releaseGet({
        url: `${sites.api}releases?per_page=${MAX_LISTED_RELEASES}`,
        maxBytes: MAX_LIST_BYTES,
        signal,
        silenceMs,
        write: (chunk) => {
          text += decoder.decode(chunk, { stream: true });
        },
      });
      return fetched.ok ? releasesOf(text + decoder.decode()) : fetched;
    },
    async download({ version, file, maxBytes, signal, write }) {
      const fetched = await releaseGet({
        url: `${sites.files}v${encodeURIComponent(version)}/${encodeURIComponent(file)}`,
        maxBytes,
        signal,
        silenceMs,
        write,
        redirectTo: sites.storage,
      });
      return fetched.ok ? ok(undefined) : fetched;
    },
  };
}

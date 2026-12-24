/** Where the release version lives: the CLI's package.json (see apps/cli/src/version.ts). */
export const VERSION_MANIFEST = "apps/cli/package.json";

export type VersionCheck =
  | { readonly ok: true; readonly version: string }
  | { readonly ok: false; readonly message: string };

/** Reads `version` from the text of a package.json. */
export function manifestVersion(text: string): string | undefined {
  try {
    const parsed: unknown = JSON.parse(text);
    if (typeof parsed !== "object" || parsed === null || !("version" in parsed)) return undefined;
    return typeof parsed.version === "string" ? parsed.version : undefined;
  } catch {
    return undefined;
  }
}

/**
 * The release version. With a tag (`v1.2.3`, from a tag push), the tag must name exactly the
 * version in the CLI's package.json, so a binary never reports a version other than its tag.
 */
export function releaseVersion(version: string, tag: string | undefined): VersionCheck {
  if (!/^\d+\.\d+\.\d+(?:-[0-9A-Za-z.-]+)?$/.test(version)) {
    return { ok: false, message: `${VERSION_MANIFEST} has no valid version ("${version}")` };
  }
  if (tag !== undefined && tag !== `v${version}`) {
    return {
      ok: false,
      message: `tag ${tag} does not match ${VERSION_MANIFEST} version ${version}`,
    };
  }
  return { ok: true, version };
}

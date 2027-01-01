import { isDistSubfolder } from "@aa/tools-build/paths";
import { DEFAULT_BASE } from "#src/site.ts";

export const DEFAULT_OUT = "dist/site";

export const USAGE = `usage: bun run build:site --releases <file> [--base <path>] [--out <dir>]
--releases  the repository's releases as JSON, from: gh api --paginate --slurp "repos/uprez-net/assessor-agent/releases?per_page=100"
--base      the path the site is served under (default ${DEFAULT_BASE})
--out       a folder under dist/, which is emptied first (default ${DEFAULT_OUT})`;

export interface SiteArgs {
  readonly releases: string;
  readonly base: string;
  readonly out: string;
}

/** `/`, or a path with a `/` at both ends; GitHub's own action gives one without the last. */
function basePath(value: string): string | undefined {
  const path = value.endsWith("/") ? value : `${value}/`;
  return /^\/(?:[A-Za-z0-9._-]+\/)*$/.test(path) ? path : undefined;
}

export function parseSiteArgs(
  argv: readonly string[],
): { ok: true; args: SiteArgs } | { ok: false; message: string } {
  const given = new Map<string, string>();
  for (let at = 0; at < argv.length; at += 2) {
    const [flag = "", value] = argv.slice(at, at + 2);
    if (!["--releases", "--base", "--out"].includes(flag) || value === undefined)
      return { ok: false, message: USAGE };
    given.set(flag, value);
  }
  const releases = given.get("--releases");
  const base = basePath(given.get("--base") ?? DEFAULT_BASE);
  const out = given.get("--out") ?? DEFAULT_OUT;
  if (releases === undefined || base === undefined || !isDistSubfolder(out))
    return { ok: false, message: USAGE };
  return { ok: true, args: { releases, base, out } };
}

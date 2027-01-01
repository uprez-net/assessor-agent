#!/usr/bin/env bun
import { resolve } from "node:path";
import { staysInRealDist } from "@aa/tools-build/paths";
import { REPO_ROOT } from "@aa/tools-build/run";
import { buildSite } from "#src/build.ts";
import { parseSiteArgs } from "#src/cli-args.ts";
import { parseReleases } from "#src/releases.ts";
import { SiteError } from "#src/site.ts";

/** Builds the website; see USAGE in cli-args.ts and docs/website.md. */
async function main(argv: readonly string[]): Promise<void> {
  const parsed = parseSiteArgs(argv);
  if (!parsed.ok) throw new SiteError(parsed.message);
  const { releases, base, out } = parsed.args;
  if (!staysInRealDist(REPO_ROOT, out)) throw new SiteError(`${out} leads out of dist/`);
  const listed = Bun.file(resolve(REPO_ROOT, releases));
  if (!(await listed.exists())) throw new SiteError(`there is no file ${releases}`);
  const count = await buildSite({
    root: REPO_ROOT,
    outDir: resolve(REPO_ROOT, out),
    base,
    releases: parseReleases(await listed.text()),
  });
  process.stdout.write(`built ${count} pages in ${out}\n`);
}

main(process.argv.slice(2)).catch((error: unknown) => {
  if (!(error instanceof SiteError)) throw error;
  process.stderr.write(`site: ${error.message}\n`);
  process.exitCode = 1;
});

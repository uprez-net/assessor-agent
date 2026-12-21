import { isRecord, readJson } from "#src/json.ts";
import { ALLOWED_LICENCES, LICENCE_EXCEPTIONS, LICENCE_OVERRIDES } from "#src/licences.ts";
import {
  installedManifestPath,
  LOCKFILE,
  type LockedPackage,
  readLockedPackages,
} from "#src/lockfile.ts";
import type { Repo } from "#src/repo.ts";
import { satisfies } from "#src/spdx.ts";
import type { CheckReport, Violation } from "#src/types.ts";

const typeOf = (entry: unknown): string | undefined => {
  if (typeof entry === "string") return entry;
  return isRecord(entry) && typeof entry.type === "string" ? entry.type : undefined;
};

/** The licence a package.json declares, as an SPDX expression; legacy `licenses` arrays are ORed. */
export function declaredLicence(manifest: unknown): string | undefined {
  if (!isRecord(manifest)) return undefined;
  if ("license" in manifest) return typeOf(manifest.license);
  if ("licenses" in manifest && Array.isArray(manifest.licenses)) {
    const types = manifest.licenses.map(typeOf);
    if (types.length === 0 || types.some((t) => t === undefined)) return undefined;
    return types.join(" OR ");
  }
  return undefined;
}

/** The licence to evaluate: the declared one, or its reviewed override. */
function effectiveLicence(pkg: LockedPackage, declared: string | undefined): string | undefined {
  const override = LICENCE_OVERRIDES.get(`${pkg.name}@${pkg.version}`);
  return override !== undefined && override.declared === declared ? override.spdx : declared;
}

/** True when the exact package is a reviewed exception and still declares its licence. */
export function excepted(pkg: Pick<LockedPackage, "name" | "version">, licence: string): boolean {
  return LICENCE_EXCEPTIONS.get(`${pkg.name}@${pkg.version}`)?.spdx === licence;
}

function formatSummary(
  counts: ReadonlyMap<string, number>,
  checked: number,
  skipped: number,
): string {
  const byLicence = [...counts.entries()]
    .sort((a, b) => b[1] - a[1] || a[0].localeCompare(b[0]))
    .map(([licence, count]) => `  ${licence}: ${count}`);
  return [
    `${checked} installed packages checked, ${skipped} platform-specific packages not installed here`,
    ...byLicence,
  ].join("\n");
}

/** A locked package's licence, read from its installed package.json. */
export interface InstalledLicence {
  /** Path of the installed package.json. */
  readonly path: string;
  /** The SPDX expression evaluated (declared, or its reviewed override); undefined if none. */
  readonly licence: string | undefined;
  /** True if the licence satisfies the allow-list. */
  readonly allowed: boolean;
}

/** The licence of a locked package, or undefined if the package is not installed here. */
export function installedLicence(repo: Repo, pkg: LockedPackage): InstalledLicence | undefined {
  const path = installedManifestPath(repo, pkg);
  if (path === undefined) return undefined;
  const licence = effectiveLicence(pkg, declaredLicence(readJson(repo, path)));
  const allowed =
    licence !== undefined && (satisfies(licence, ALLOWED_LICENCES) || excepted(pkg, licence));
  return { path, licence, allowed };
}

/**
 * How the licence gate judges one locked package: a platform-specific package for another host is
 * skipped, any other package that is not installed fails, an installed one passes if its licence
 * is allowed. The release licence report uses the same verdict.
 */
export type GateVerdict = "allowed" | "not-allowed" | "not-installed" | "other-platform";

/** The gate's verdict on a locked package, given its installed licence (undefined if none). */
export function gateVerdict(pkg: LockedPackage, found: InstalledLicence | undefined): GateVerdict {
  if (found === undefined) return pkg.platformSpecific ? "other-platform" : "not-installed";
  return found.allowed ? "allowed" : "not-allowed";
}

/** check:licence — every package installed from bun.lock has an allowed licence. */
export function checkLicence(repo: Repo): CheckReport {
  const locked = readLockedPackages(repo);
  if (locked === undefined) {
    const message = "bun.lock is missing or cannot be parsed";
    return { violations: [{ file: LOCKFILE, line: 0, rule: "licence/lockfile", message }] };
  }
  const violations: Violation[] = [];
  const counts = new Map<string, number>();
  let skipped = 0;
  for (const pkg of locked) {
    const id = `${pkg.name}@${pkg.version}`;
    const found = installedLicence(repo, pkg);
    const verdict = gateVerdict(pkg, found);
    if (verdict === "other-platform") {
      skipped++;
      continue;
    }
    if (found === undefined) {
      const message = `${id} is in bun.lock but not installed; run bun install --frozen-lockfile`;
      violations.push({ file: LOCKFILE, line: 0, rule: "licence/not-installed", message });
      continue;
    }
    const label = found.licence ?? "(none)";
    counts.set(label, (counts.get(label) ?? 0) + 1);
    if (verdict === "not-allowed") {
      violations.push({
        file: found.path,
        line: 0,
        rule: "licence/not-allowed",
        message: `${id} is licensed "${label}", which is not on the allow-list`,
      });
    }
  }
  return { violations, summary: formatSummary(counts, locked.length - skipped, skipped) };
}

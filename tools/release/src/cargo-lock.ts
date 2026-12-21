/**
 * The Rust crates of the desktop app (P14-T16, SR-3), read from its Cargo.lock: every crate from
 * the registry with its version, its checksum and the crates it depends on, for the SBOM. The
 * app's own crate (no source) is the root, not a component.
 */

export interface Crate {
  readonly name: string;
  readonly version: string;
  /** The registry's SHA-256 of the `.crate` file. */
  readonly checksum: string;
  /** The names of the crates it depends on (with a version when the lock gives one). */
  readonly dependsOn: readonly string[];
}

export const CARGO_LOCK = "apps/desktop/src-tauri/Cargo.lock";

const field = (block: string, name: string): string | undefined =>
  block.match(new RegExp(`^${name} = "([^"]*)"$`, "m"))?.[1];

/** Every registry crate in a Cargo.lock, sorted by name then version. */
export function parseCargoLock(text: string): Crate[] {
  const crates: Crate[] = [];
  for (const block of text.split(/^\[\[package\]\]$/m).slice(1)) {
    const name = field(block, "name");
    const version = field(block, "version");
    const checksum = field(block, "checksum");
    if (name === undefined || version === undefined || checksum === undefined) continue;
    const list = block.match(/^dependencies = \[([^\]]*)\]/m)?.[1] ?? "";
    const dependsOn = [...list.matchAll(/"([^"]+)"/g)].map((match) => match[1] as string);
    crates.push({ name, version, checksum, dependsOn });
  }
  return crates.sort((a, b) =>
    a.name === b.name ? a.version.localeCompare(b.version) : a.name < b.name ? -1 : 1,
  );
}

export const cargoPurl = (crate: Pick<Crate, "name" | "version">): string =>
  `pkg:cargo/${crate.name}@${crate.version}`;

/** The purl of a dependency named in the lock: `name` alone, or `name version` when ambiguous. */
function dependencyPurl(dependency: string, crates: readonly Crate[]): string | undefined {
  const [name, version] = dependency.split(" ");
  const match = crates.find(
    (c) => c.name === name && (version === undefined || c.version === version),
  );
  return match === undefined ? undefined : cargoPurl(match);
}

/** The crates as CycloneDX components: optional, as only the desktop app carries them. */
export function crateComponents(crates: readonly Crate[]): Record<string, unknown>[] {
  return crates.map((crate) => ({
    type: "library",
    "bom-ref": cargoPurl(crate),
    name: crate.name,
    version: crate.version,
    scope: "optional",
    hashes: [{ alg: "SHA-256", content: crate.checksum }],
    purl: cargoPurl(crate),
  }));
}

/** Each crate's dependencies in the SBOM's graph. */
export function crateDependencies(crates: readonly Crate[]): Record<string, unknown>[] {
  return crates.map((crate) => ({
    ref: cargoPurl(crate),
    dependsOn: crate.dependsOn
      .map((dependency) => dependencyPurl(dependency, crates))
      .filter((purl): purl is string => purl !== undefined),
  }));
}

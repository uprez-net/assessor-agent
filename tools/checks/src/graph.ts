/**
 * The workspace dependency graph: the single source of truth for the "May import" column of
 * BUILD-SPEC, Architecture and repo layout. Keys are workspace folders; values are the
 * `@aa/<name>` packages that workspace may import and must list in its package.json.
 */

/** Lower packages, each with the packages it may import, by short name. */
const LOWER_PACKAGES = {
  core: [],
  crypto: ["core"],
  assets: ["core"],
  store: ["core", "crypto"],
  audit: ["core", "crypto", "store"],
  controls: ["core", "assets"],
  parse: ["core"],
  sandbox: ["core"],
  ingest: ["core", "crypto", "store", "sandbox", "audit"],
  vector: ["core", "crypto", "store"],
  search: ["core", "crypto", "store", "vector"],
  memory: ["core", "store", "search", "llm"],
  rules: ["core", "controls", "store", "search"],
  llm: ["core"],
  guards: ["core", "store", "search"],
  agent: ["core", "llm", "search", "memory", "rules", "guards", "controls", "audit"],
  export: ["core", "store", "controls", "audit", "crypto"],
  ui: ["core"],
} as const satisfies Record<string, readonly string[]>;

const LOWER_NAMES = Object.keys(LOWER_PACKAGES);

/** The evaluation package may import every other package, but no app. */
const EVAL = "eval";

const scoped = (names: readonly string[]) => names.map((name) => `@aa/${name}`).sort();

/** Workspace folder to the sorted `@aa/*` packages it may import. */
export const WORKSPACE_GRAPH: Readonly<Record<string, readonly string[]>> = {
  ...Object.fromEntries(
    Object.entries(LOWER_PACKAGES).map(([name, deps]) => [`packages/${name}`, scoped(deps)]),
  ),
  [`packages/${EVAL}`]: scoped(LOWER_NAMES),
  // The spec table says apps/cli may import "everything"; P0-T1 decided it excludes @aa/eval,
  // so the evaluation harness never ships in the binary. This row records that decision.
  "apps/cli": scoped(LOWER_NAMES),
  // The desktop app's webview (decision 0010) draws only: the schemas and the shell's pure state.
  "apps/desktop": scoped(["core", "ui"]),
};

/** The `@aa/*` packages a workspace may import, or undefined if the workspace is not in the graph. */
export function allowedImports(workspace: string): ReadonlySet<string> | undefined {
  const deps = WORKSPACE_GRAPH[workspace];
  return deps === undefined ? undefined : new Set(deps);
}

/** The package name part of an `@aa/...` specifier (`@aa/core/x` gives `@aa/core`), else undefined. */
export function aaPackageOf(specifier: string): string | undefined {
  const match = /^@aa\/[^/]+/.exec(specifier);
  return match?.[0];
}

/** A package entry that only one workspace's product code may import. */
export interface RestrictedEntry {
  /** The workspace that exports it. */
  readonly owner: string;
  /** Its `exports` key in the owner's package.json. */
  readonly key: string;
  /** The file it loads, relative to the owner; no other `exports` key may point at it. */
  readonly target: string;
  /** The one workspace whose product code may import it. */
  readonly only: string;
}

/**
 * `@aa/store/audit` holds the audit table and the seal writer: any other package could break
 * the audit log with them.
 */
export const RESTRICTED_ENTRIES: readonly RestrictedEntry[] = [
  { owner: "packages/store", key: "./audit", target: "./src/audit.ts", only: "packages/audit" },
];

/** The specifier of a restricted entry: `@aa/store/audit` for store's `./audit`. */
export const specifierOf = ({ owner, key }: RestrictedEntry) =>
  `@aa/${owner.slice(owner.lastIndexOf("/") + 1)}${key.slice(1)}`;

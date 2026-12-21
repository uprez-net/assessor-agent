import { readdirSync, readFileSync, realpathSync, statSync } from "node:fs";
import { join, posix, relative, sep } from "node:path";

/**
 * Read-only view of a repository. Paths are relative to the repo root and use `/`.
 * Checks only see the repo through this interface, so tests can run them on an in-memory repo.
 */
export interface Repo {
  /** File contents, or undefined if there is no such file. */
  readText(path: string): string | undefined;
  /** File bytes, or undefined if there is no such file. */
  readBytes(path: string): Uint8Array | undefined;
  /** Names of the entries in a directory, or an empty list if it does not exist. */
  listDir(path: string): readonly string[];
  isDir(path: string): boolean;
  /**
   * The path with every symlink followed, relative to the repo root (`../…` or absolute when it
   * leads outside the repo), or undefined if nothing is there.
   */
  realPath(path: string): string | undefined;
}

/** Directory names that no check descends into: installed packages, git data and build output. */
export const BUILD_DIRS: ReadonlySet<string> = new Set(["node_modules", ".git", "dist"]);

/**
 * Build output at fixed paths, which no check descends into either: the desktop crate's Cargo
 * output and the schemas tauri-build generates (decision 0010). Both are git-ignored. By path, not
 * by name, so a source folder named `target` or `gen` elsewhere is still checked.
 */
export const BUILD_PATHS: ReadonlySet<string> = new Set([
  "apps/desktop/src-tauri/target",
  "apps/desktop/src-tauri/gen",
]);

/**
 * Directory names the source scanners skip: build output only. Code under fixtures/ is scanned
 * too, because product code can import it; it counts as test code (see sources.ts).
 */
export const SOURCE_SKIPPED: ReadonlySet<string> = BUILD_DIRS;

/**
 * Every file under `dir`, recursively, skipping directories whose name is in `skip`. Throws on a
 * symlink loop (a folder that links back to itself or to a folder above it), so a check fails
 * closed instead of recursing until the file system gives up.
 */
export function walkFiles(
  repo: Repo,
  dir: string,
  skip: ReadonlySet<string> = SOURCE_SKIPPED,
): string[] {
  const walk = (path: string, above: readonly string[]): string[] => {
    const real = repo.realPath(path) ?? path;
    if (above.includes(real)) {
      throw new Error(`symlink loop: ${path} leads back to ${real}; remove the link`);
    }
    const chain = [...above, real];
    const out: string[] = [];
    for (const name of [...repo.listDir(path)].sort()) {
      if (skip.has(name)) continue;
      const child = path === "" ? name : posix.join(path, name);
      if (BUILD_PATHS.has(child)) continue;
      if (repo.isDir(child)) out.push(...walk(child, chain));
      else out.push(child);
    }
    return out;
  };
  return walk(dir, []);
}

/** A repo backed by the file system at `root`. */
export function diskRepo(root: string): Repo {
  /** Nothing there, a file where the path needs a folder (ENOTDIR) included, is undefined. */
  const stat = (path: string) => {
    try {
      return statSync(join(root, path), { throwIfNoEntry: false });
    } catch (error) {
      if ((error as { code?: unknown }).code === "ENOTDIR") return undefined;
      throw error;
    }
  };
  const realRoot = () => realpathSync(root);
  return {
    readText: (path) => (stat(path)?.isFile() ? readFileSync(join(root, path), "utf8") : undefined),
    readBytes: (path) => (stat(path)?.isFile() ? readFileSync(join(root, path)) : undefined),
    listDir: (path) => (stat(path)?.isDirectory() ? readdirSync(join(root, path)) : []),
    isDir: (path) => stat(path)?.isDirectory() ?? false,
    realPath: (path) => {
      try {
        return relative(realRoot(), realpathSync(join(root, path)))
          .split(sep)
          .join("/");
      } catch {
        return undefined; // nothing there, or a file where the path needs a folder
      }
    },
  };
}

/**
 * A repo held in memory: a map from file path to contents, text or bytes. Directories are implied
 * by paths.
 */
export function memoryRepo(files: Readonly<Record<string, string | Uint8Array>>): Repo {
  const prefix = (path: string) => (path === "" ? "" : `${path}/`);
  const children = (path: string) => {
    const names = new Set<string>();
    for (const file of Object.keys(files)) {
      if (!file.startsWith(prefix(path))) continue;
      const first = file.slice(prefix(path).length).split("/")[0];
      if (first) names.add(first);
    }
    return [...names];
  };
  return {
    readText: (path) => {
      const file = files[path];
      return typeof file === "string" || file === undefined ? file : new TextDecoder().decode(file);
    },
    readBytes: (path) => {
      const file = files[path];
      return typeof file === "string" ? new TextEncoder().encode(file) : file;
    },
    listDir: children,
    isDir: (path) => files[path] === undefined && children(path).length > 0,
    realPath: (path) =>
      path === "" || files[path] !== undefined || children(path).length > 0 ? path : undefined,
  };
}

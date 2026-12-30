import type { RepositoryFile } from "#src/connectors/github/reader.ts";
import { MAX_DOCUMENT_BYTES } from "#src/connectors/github/table.ts";

/**
 * Which files of a repository are documents worth collecting (decision 0015): by name and folder
 * only, so nothing is read before the assessor has seen the list. The codebase is not collected.
 */

/** The kinds of file that hold a document the engine can read. */
const DOCUMENT = /\.(?:md|markdown|mdx|txt|rst|adoc|pdf|docx|xlsx|pptx|csv)$/i;

/** Documents known by their own name, wherever they are; some have no extension. */
const KNOWN_NAME =
  /^(?:readme|security|architecture|codeowners|contributing|threat[-_ ]?model|runbook)(?:[-_.].*)?$/i;

/** Folders that hold documents about how a system is run and protected. */
const DOCUMENT_FOLDER =
  /^(?:docs?|documentation|adrs?|decisions|architecture|design|runbooks?|playbooks?|polic(?:y|ies)|procedures?|standards?|security|compliance|governance|operations|ops)$/i;

/** Words that name such a document in any folder. */
const TOPIC =
  /(?:security|policy|policies|runbook|playbook|incident|backup|recovery|continuity|access[-_ ]?control|architecture|threat|risk|hardening|patching|encryption|logging|monitoring|onboarding|offboarding|privacy|compliance)/i;

/** Folders of other people's code, build output or test data: never the client's own documents. */
const NOT_OURS =
  /^(?:node_modules|vendor|third[-_]?party|dist|build|out|target|\.git|__tests__|tests?|fixtures|examples?|site-packages)$/i;

function isDocument({ path, sizeBytes }: RepositoryFile): boolean {
  if (sizeBytes === 0 || sizeBytes > MAX_DOCUMENT_BYTES) return false;
  const folders = path.split("/");
  const name = folders.pop() ?? "";
  if (folders.some((folder) => NOT_OURS.test(folder))) return false;
  if (KNOWN_NAME.test(name) && (DOCUMENT.test(name) || !name.includes("."))) return true;
  return DOCUMENT.test(name) && (folders.some((f) => DOCUMENT_FOLDER.test(f)) || TOPIC.test(name));
}

/** The documents to suggest from a repository, in path order. */
export const documentsIn = (files: readonly RepositoryFile[]): RepositoryFile[] =>
  files.filter(isDocument).sort((a, b) => (a.path < b.path ? -1 : 1));

/** Documents of one folder, which are chosen together. */
export interface DocumentGroup {
  /** The folder's path; "" for the top of the repository. */
  readonly folder: string;
  readonly files: readonly RepositoryFile[];
}

const folderOf = (path: string, depth: number) =>
  path.split("/").slice(0, -1).slice(0, depth).join("/");

/** `files` by folder, as deep as keeps to at most `most` groups; one group of all if none does. */
export function groupsOf(files: readonly RepositoryFile[], most: number): DocumentGroup[] {
  const grouped = (depth: number) => Map.groupBy(files, ({ path }) => folderOf(path, depth));
  const depths = [4, 3, 2, 1].map(grouped);
  const groups = depths.find((found) => found.size <= most) ?? grouped(0);
  return [...groups].map(([folder, own]) => ({ folder, files: own }));
}

import type { FieldSpec, FieldValues } from "@aa/core";
import { type DocumentGroup, groupsOf, type RepositoryFile } from "@aa/llm";
import { shown } from "#src/output.ts";

/** The most documents one import takes. */
export const MAX_DOCUMENTS = 200;
/** The most folders the form lists, to fit a small terminal; more are grouped by the one above. */
const MAX_GROUPS = 10;
/** How much of a label or hint a form draws. */
const SHOWN = 200;
const OTHER_PATHS = "otherPaths";

const cut = (text: string) => (text.length > SHOWN ? `${text.slice(0, SHOWN)}…` : text);
const count = (files: number) => `${files} ${files === 1 ? "document" : "documents"}`;
const namesIn = ({ folder, files }: DocumentGroup) =>
  files.map(({ path }) => (folder === "" ? path : path.slice(folder.length + 1))).join(", ");

/** The documents of a repository as a form: a switch for each folder, and room for other paths. */
export interface DocumentForm {
  readonly fields: readonly FieldSpec[];
  /** The files the filled form asks for, or what is wrong with it, in words. */
  chosen(values: FieldValues): readonly RepositoryFile[] | string;
}

/**
 * The form for `suggested` documents out of all of a repository's `files`. `before` is the form as
 * it was last filled, when it is asked again. Folders start switched on, up to the most one import
 * takes.
 */
export function documentForm(
  files: readonly RepositoryFile[],
  suggested: readonly RepositoryFile[],
  before?: FieldValues,
): DocumentForm {
  const groups = groupsOf(suggested, MAX_GROUPS);
  let total = 0;
  const switches = groups.map((group, index): FieldSpec => {
    total += group.files.length;
    const name = `folder${index}`;
    const folder = group.folder === "" ? "Top folder" : `${shown(group.folder)}/`;
    const label = groups.length === 1 ? "All suggested documents" : folder;
    return {
      kind: "toggle",
      name,
      label: `${cut(label)} (${count(group.files.length)})`,
      hint: cut(shown(namesIn(group))),
      initial: before === undefined ? total <= MAX_DOCUMENTS : before[name] === true,
    };
  });
  const typed = before?.[OTHER_PATHS];
  const other: FieldSpec = {
    kind: "text",
    name: OTHER_PATHS,
    label: "Other files, separated by commas",
    placeholder: "infra/README.md, ops/restore.txt",
    hint: "paths in the repository, for a document not listed here",
    ...(typeof typed === "string" && { initial: typed.slice(0, SHOWN) }),
  };
  return {
    fields: [...switches, other],
    chosen(values) {
      const picked = new Set(
        groups.flatMap((group, index) => (values[`folder${index}`] === true ? group.files : [])),
      );
      const typedPaths = String(values[OTHER_PATHS] ?? "").split(",");
      for (const path of typedPaths.map((text) => text.trim()).filter((text) => text !== "")) {
        const found = files.find((file) => file.path === path);
        if (found === undefined) return `The repository has no file ${cut(shown(path))}.`;
        picked.add(found);
      }
      if (picked.size === 0) return "Choose at least one folder or file.";
      if (picked.size > MAX_DOCUMENTS)
        return `That is ${picked.size} documents. Choose up to ${MAX_DOCUMENTS} for one import.`;
      return [...picked];
    },
  };
}

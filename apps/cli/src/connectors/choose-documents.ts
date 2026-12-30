import { type FieldSpec, type FieldValues, MAX_COLLECTED_DOCUMENTS } from "@aa/core";
import {
  codeFilesIn,
  type DocumentGroup,
  groupsOf,
  MAX_PROFILED_FILES,
  mayBeCollected,
  type RepositoryFile,
} from "@aa/llm";
import { shown } from "#src/output.ts";

/** The most folders the form lists, to fit a small terminal; more are grouped by the one above. */
const MAX_GROUPS = 10;
/** The most switches one form holds beside its text field and the profile, when large folders come in parts. */
const MAX_SWITCHES = 38;
/** How much of a path a label or an answer draws. */
const SHOWN = 200;
const OTHER_PATHS = "otherPaths";
const PROFILE = "codeProfile";

const cut = (text: string) => (text.length > SHOWN ? `${text.slice(0, SHOWN)}…` : text);
const count = (files: number) => `${files} ${files === 1 ? "document" : "documents"}`;
const labelOf = ({ folder, part, files }: DocumentGroup) => {
  const name = folder === "" ? "Top folder" : `${cut(shown(folder))}/`;
  return `${name}${part === undefined ? "" : ` part ${part}`} (${count(files.length)})`;
};

/** The files to import, and whether to make the security profile of the code too. */
export interface ChosenDocuments {
  readonly files: readonly RepositoryFile[];
  readonly profile: boolean;
}

/**
 * The documents of a repository as a form: a switch for each folder with the name of every file in
 * it, and room for other paths.
 */
export interface DocumentForm {
  readonly fields: readonly FieldSpec[];
  /** How many of the suggested documents have no switch, because the form has no room for them. */
  readonly unlisted: number;
  /** What the filled form asks for, or what is wrong with it, in words. */
  chosen(values: FieldValues): ChosenDocuments | string;
}

/**
 * The form for `suggested` documents out of all of a repository's `files`. `before` is the form as
 * it was last filled, when it is asked again. Folders start switched on, up to the most one import
 * takes; a folder larger than that comes in parts.
 */
export function documentForm(
  files: readonly RepositoryFile[],
  suggested: readonly RepositoryFile[],
  before?: FieldValues,
): DocumentForm {
  const code = codeFilesIn(files).length;
  // The security profile is a document too, so a folder's part leaves room for it.
  const most = MAX_COLLECTED_DOCUMENTS - (code === 0 ? 0 : 1);
  const all = groupsOf(suggested, MAX_GROUPS, most);
  const groups = all.slice(0, MAX_SWITCHES);
  const unlisted = all.slice(MAX_SWITCHES).reduce((sum, group) => sum + group.files.length, 0);
  let total = 0;
  const switches = groups.map((group, index): FieldSpec => {
    total += group.files.length;
    const name = `folder${index}`;
    return {
      kind: "toggle",
      name,
      label: labelOf(group),
      items: group.files.map(({ path }) => shown(path)),
      initial: before === undefined ? total <= most : before[name] === true,
    };
  });
  const typed = before?.[OTHER_PATHS];
  const other: FieldSpec = {
    kind: "text",
    name: OTHER_PATHS,
    label: "Other documents, separated by commas",
    placeholder: "infra/README.md, ops/restore.txt",
    hint: "paths in the repository, for a document not listed here",
    ...(typeof typed === "string" && { initial: typed }),
  };
  const profile: FieldSpec = {
    kind: "toggle",
    name: PROFILE,
    label: "Security profile of the code (1 document)",
    items: [
      `Reads ${Math.min(code, MAX_PROFILED_FILES)} of ${code} files of code and settings, and keeps only the lines it quotes.`,
    ],
    initial: before === undefined || before[PROFILE] === true,
  };
  return {
    unlisted,
    fields: [...switches, ...(code === 0 ? [] : [profile]), other],
    chosen(values) {
      const picked = new Set(
        groups.flatMap((group, index) => (values[`folder${index}`] === true ? group.files : [])),
      );
      const typedPaths = String(values[OTHER_PATHS] ?? "").split(",");
      for (const path of typedPaths.map((text) => text.trim()).filter((text) => text !== "")) {
        const found = files.find((file) => file.path === path);
        if (found === undefined) return `The repository has no file ${cut(shown(path))}.`;
        if (!mayBeCollected(path))
          return `${cut(shown(path))} is not a document. Source code and settings are not collected.`;
        picked.add(found);
      }
      const withProfile = code > 0 && values[PROFILE] === true;
      const total = picked.size + (withProfile ? 1 : 0);
      if (total === 0) return "Choose at least one folder or file.";
      if (total > MAX_COLLECTED_DOCUMENTS)
        return `That is ${total} documents. Choose up to ${MAX_COLLECTED_DOCUMENTS} for one import.`;
      return { files: [...picked], profile: withProfile };
    },
  };
}

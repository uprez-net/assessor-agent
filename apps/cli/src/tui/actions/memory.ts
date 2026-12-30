import { MAX_SEARCH_HITS, MemoryItemId, MemoryKind } from "@aa/core";
import { parseQuery } from "@aa/search";
import {
  renderAddText,
  renderDeleteText,
  renderEditText,
  renderListText,
  renderMemorySearchText,
} from "#src/memory/render.ts";
import { runAdd, runDelete, runEdit, runList, runMemorySearch } from "#src/memory/run.ts";
import { parsedBy, parseLimit } from "#src/options.ts";
import {
  flagOf,
  optionalText,
  report,
  showError,
  type TuiAction,
  textOf,
} from "#src/tui/action.ts";
import { opened } from "#src/tui/actions/opened.ts";
import { controlsField, parseControls, parsedField, requiredField } from "#src/tui/fields.ts";

const GROUP = "Memory";

const parseItemId = parsedBy(MemoryItemId, "a memory item id");
const parseKind = parsedBy(MemoryKind, "note, decision, style or rfi");

const ADDED_KINDS = MemoryKind.exclude(["decision"]).options.map((value) => ({
  value,
  label: value,
}));
const ALL_KINDS = [
  { value: "", label: "Every kind" },
  ...MemoryKind.options.map((value) => ({ value, label: value })),
];
const idField = {
  kind: "text",
  name: "id",
  label: "Item id",
  required: true,
  hint: "from the list of items",
} as const;

const add: TuiAction = {
  id: "memory-add",
  lane: "beside",
  turn: "memory",
  title: "Memory: add a note, style rule or RFI answer",
  group: GROUP,
  slash: "remember",
  keywords: "aa memory add note style rfi",
  restField: "text",
  fields: [
    { kind: "text", name: "text", label: "Text", required: true, hint: "kept encrypted" },
    {
      kind: "select",
      name: "kind",
      label: "Kind",
      choices: ADDED_KINDS,
      initial: "note",
      hint: "a note, a house-style rule or an RFI answer",
    },
    controlsField("Controls it is about", "separated by commas"),
  ],
  async run(context, values) {
    const kind = requiredField(values, "kind", "Kind", parseKind);
    if (!kind.ok) return showError(context, "Memory", kind.error);
    const controls = parsedField(values, "controls", "Controls", parseControls);
    if (!controls.ok) return showError(context, "Memory", controls.error);
    const request = {
      kind: kind.value,
      text: textOf(values, "text"),
      ismIds: controls.value ?? [],
    };
    report(
      context,
      "Memory",
      await runAdd(opened(context), request, context.deps.clock),
      renderAddText,
    );
  },
};

const list: TuiAction = {
  id: "memory-list",
  lane: "beside",
  title: "Memory: list the items",
  group: GROUP,
  slash: "memory",
  keywords: "aa memory list notes decisions",
  fields: [
    {
      kind: "select",
      name: "kind",
      label: "Kind",
      choices: ALL_KINDS,
      initial: "",
      hint: "every kind unless you choose one",
    },
    controlsField("Only about these controls", "separated by commas"),
  ],
  async run(context, values) {
    const kind = parsedField(values, "kind", "Kind", parseKind);
    if (!kind.ok) return showError(context, "Memory", kind.error);
    const controls = parsedField(values, "controls", "Controls", parseControls);
    if (!controls.ok) return showError(context, "Memory", controls.error);
    const filter = {
      ...(kind.value !== undefined && { kinds: [kind.value] }),
      ...(controls.value !== undefined && { ismIds: controls.value }),
    };
    report(context, "Memory", await runList(opened(context), filter), renderListText);
  },
};

const search: TuiAction = {
  id: "memory-search",
  lane: "beside",
  title: "Memory: search",
  group: GROUP,
  slash: "recall",
  keywords: "aa memory search find",
  restField: "query",
  fields: [
    {
      kind: "text",
      name: "query",
      label: "Words to find",
      required: true,
      hint: '"quoted words" must appear together',
    },
    {
      kind: "text",
      name: "limit",
      label: "Hits to show",
      initial: "10",
      hint: `1 to ${MAX_SEARCH_HITS}`,
    },
    {
      kind: "select",
      name: "kind",
      label: "Kind",
      choices: ALL_KINDS,
      initial: "",
      hint: "every kind unless you choose one",
    },
    {
      kind: "toggle",
      name: "any",
      label: "Any of the words, not all",
      hint: "finds more, less exactly",
    },
    {
      kind: "toggle",
      name: "keywordOnly",
      label: "Keyword only, without the embedding model",
      hint: "exact words only; works with no model running",
    },
  ],
  async run(context, values) {
    const text = textOf(values, "query");
    const query = parseQuery(text);
    if (!query.ok) return showError(context, "Memory search", query.error);
    const limit = parsedField(values, "limit", "Hits to show", parseLimit);
    if (!limit.ok) return showError(context, "Memory search", limit.error);
    const kind = parsedField(values, "kind", "Kind", parseKind);
    if (!kind.ok) return showError(context, "Memory search", kind.error);
    const request = {
      query: query.value,
      text,
      limit: limit.value ?? 10,
      any: flagOf(values, "any"),
      keywordOnly: flagOf(values, "keywordOnly"),
      filter: kind.value === undefined ? {} : { kinds: [kind.value] },
    };
    const result = await runMemorySearch(opened(context), request, context.deps);
    report(context, `Memory search: ${text}`, result, renderMemorySearchText);
  },
};

const edit: TuiAction = {
  id: "memory-edit",
  lane: "beside",
  turn: "memory",
  title: "Memory: edit an item",
  group: GROUP,
  slash: "memory-edit",
  keywords: "aa memory edit change",
  restField: "id",
  fields: [
    idField,
    { kind: "text", name: "text", label: "New text", hint: "leave empty to keep it" },
    controlsField("New controls", "replace the old; leave empty to keep them"),
  ],
  async run(context, values) {
    const id = requiredField(values, "id", "Item id", parseItemId);
    if (!id.ok) return showError(context, "Memory", id.error);
    const controls = parsedField(values, "controls", "Controls", parseControls);
    if (!controls.ok) return showError(context, "Memory", controls.error);
    const request = { id: id.value, text: optionalText(values, "text"), ismIds: controls.value };
    report(
      context,
      "Memory",
      await runEdit(opened(context), request, context.deps.clock),
      renderEditText,
    );
  },
};

const remove: TuiAction = {
  id: "memory-delete",
  lane: "beside",
  turn: "memory",
  title: "Memory: delete an item",
  group: GROUP,
  slash: "forget",
  keywords: "aa memory delete remove forget",
  restField: "id",
  fields: [idField],
  async run(context, values) {
    const id = requiredField(values, "id", "Item id", parseItemId);
    if (!id.ok) return showError(context, "Memory", id.error);
    const sure = await context.deps.prompter.confirm({
      message: `Delete memory item ${id.value}? The delete is audited and cannot be undone.`,
      initialValue: false,
    });
    if (!sure.ok || !sure.value) return;
    report(
      context,
      "Memory",
      await runDelete(opened(context), id.value, context.deps.clock),
      renderDeleteText,
    );
  },
};

export const MEMORY_ACTIONS: readonly TuiAction[] = [add, list, search, edit, remove];

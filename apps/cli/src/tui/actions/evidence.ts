import { Classification, MAX_SEARCH_HITS } from "@aa/core";
import { checkEvidencePath, checkIngestOptions } from "@aa/ingest";
import { parseQuery } from "@aa/search";
import { rebuildIndex, renderRebuildText } from "#src/commands/index-rebuild.ts";
import { ingestInto, PARSE_WORKERS_HELP, parseWorkers } from "#src/commands/ingest.ts";
import { renderIngestText } from "#src/ingest/render.ts";
import { parseLimit } from "#src/options.ts";
import { renderSearchText } from "#src/search/render.ts";
import { runSearch } from "#src/search/run.ts";
import {
  type ActionContext,
  flagOf,
  optionalText,
  report,
  showError,
  type TuiAction,
  textOf,
} from "#src/tui/action.ts";
import { opened } from "#src/tui/actions/opened.ts";
import { parallelField, parsedField, withParallel } from "#src/tui/fields.ts";

const GROUP = "Evidence";

const LABELS = [
  { value: "", label: "The engagement's classification" },
  ...Classification.options.map((value) => ({ value, label: value })),
];

/** `aa ingest`: Esc stops it after the file in hand, which is left for the next run. */
const ingest: TuiAction = {
  id: "ingest",
  lane: "background",
  title: "Ingest evidence",
  group: GROUP,
  slash: "ingest",
  keywords: "aa ingest add files folder import",
  restField: "path",
  cancellable: true,
  fields: [
    {
      kind: "text",
      name: "path",
      label: "Folder or file",
      required: true,
      hint: "originals are only read",
    },
    {
      kind: "select",
      name: "label",
      label: "Classification of this evidence",
      choices: LABELS,
      hint: "recorded with each file",
    },
    {
      kind: "text",
      name: "from",
      label: "Supplied by",
      placeholder: "the client's ISSO",
      hint: "who gave it to you; kept encrypted",
    },
    {
      kind: "toggle",
      name: "hidden",
      label: "Include hidden files and folders",
      hint: "names starting with a dot are skipped otherwise",
    },
    {
      kind: "toggle",
      name: "noEmbed",
      label: "Do not embed the new chunks now",
      hint: "faster ingest; the first search embeds them instead",
    },
    parallelField,
    {
      kind: "text",
      name: "parseWorkers",
      label: "Files parsed at once",
      placeholder: "1",
      hint: PARSE_WORKERS_HELP,
    },
  ],
  async run(context, values) {
    const engagement = opened(context);
    const path = textOf(values, "path");
    const label = Classification.safeParse(textOf(values, "label"));
    const options = {
      label: label.success ? label.data : undefined,
      suppliedBy: optionalText(values, "from"),
    };
    const checked = checkIngestOptions(options, engagement.manifest.classification);
    const found = checked.ok ? await checkEvidencePath(path) : checked;
    if (!found.ok) return showError(context, "Ingest", found.error);
    const deps = withParallel(context.deps, values);
    if (!deps.ok) return showError(context, "Ingest", deps.error);
    const workers = parsedField(values, "parseWorkers", "Files parsed at once", parseWorkers);
    if (!workers.ok) return showError(context, "Ingest", workers.error);
    context.work.stage("Copying, hashing and parsing each file in the sandbox");
    const result = await ingestInto(engagement, deps.value, {
      path,
      ...options,
      includeHidden: flagOf(values, "hidden"),
      signal: context.work.signal,
      onProgress: (done, total) => context.work.progress(done, total),
      embed: !flagOf(values, "noEmbed"),
      parallel: deps.value.parallel,
      parseWorkers: workers.value,
      onEmbedProgress: embeddingProgress(context),
    });
    report(context, "Ingest", result, renderIngestText);
  },
};

/** Shows the embedding step and its chunk count in the work panel, once it starts. */
export function embeddingProgress(context: ActionContext) {
  let started = false;
  return (done: number, total: number) => {
    if (!started) context.work.stage("Embedding the chunks for search by meaning");
    started = true;
    context.work.progress(done, total);
  };
}

const search: TuiAction = {
  id: "search",
  lane: "beside",
  title: "Search the evidence",
  group: GROUP,
  slash: "search",
  keywords: "aa search find keyword meaning",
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
    const engagement = opened(context);
    const text = textOf(values, "query");
    const query = parseQuery(text);
    const limit = parsedField(values, "limit", "Hits to show", parseLimit);
    if (!query.ok) return showError(context, "Search", query.error);
    if (!limit.ok) return showError(context, "Search", limit.error);
    context.work.stage("Indexing new chunks, then searching");
    const request = {
      query: query.value,
      text,
      limit: limit.value ?? 10,
      any: flagOf(values, "any"),
      keywordOnly: flagOf(values, "keywordOnly"),
    };
    report(
      context,
      `Search: ${text}`,
      await runSearch(engagement, request, context.deps),
      renderSearchText,
    );
  },
};

const indexRebuild: TuiAction = {
  id: "index-rebuild",
  lane: "background",
  title: "Rebuild the search index",
  group: GROUP,
  slash: "reindex",
  keywords: "aa index rebuild embeddings vectors",
  cancellable: true,
  fields: [parallelField],
  async run(context, values) {
    const engagement = opened(context);
    const deps = withParallel(context.deps, values);
    if (!deps.ok) return showError(context, "Index", deps.error);
    context.work.stage("Rebuilding the keyword and vector indexes");
    const rebuilt = await rebuildIndex(engagement, deps.value, embeddingProgress(context));
    report(context, "Index", rebuilt, renderRebuildText);
  },
};

export const EVIDENCE_ACTIONS: readonly TuiAction[] = [ingest, search, indexRebuild];

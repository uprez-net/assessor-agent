import { aaError, err, ok, type Result } from "@aa/core";
import { sandboxParser } from "@aa/ingest";
import {
  connectorProxy,
  documentsIn,
  GITHUB_HOST,
  type GithubReader,
  type GithubRepository,
  RepositoryName,
  type RepositorySnapshot,
} from "@aa/llm";
import type { IngestSteps } from "#src/commands/ingest.ts";
import { documentForm } from "#src/connectors/choose-documents.ts";
import { collectDocuments } from "#src/connectors/collect.ts";
import { renderImportText } from "#src/connectors/render.ts";
import { type RepositoryChoice, repositoryPlan } from "#src/connectors/repository-plan.ts";
import { signIn } from "#src/connectors/sign-in.ts";
import { shown } from "#src/output.ts";
import { CANCELLED } from "#src/prompt/prompter.ts";
import { type ActionContext, report, showError } from "#src/tui/action.ts";
import { opened } from "#src/tui/actions/opened.ts";

const TITLE = "Import from GitHub";
const NOT_A_REPOSITORY = aaError(
  "USER_INVALID_ARGUMENT",
  "Give the repository as owner/name, such as example/widgets",
);
const KEY_HELP =
  "Make a fine-grained token on GitHub: Settings, Developer settings, Personal access tokens. Choose only the repositories in scope, give Contents read-only access and set an expiry date. aa cannot see what a fine-grained token may do, so check it there.";

async function chooseRepository(
  { store }: ActionContext,
  repositories: readonly GithubRepository[],
): Promise<Result<RepositoryName>> {
  const picked = await store.ask({
    kind: "select",
    title: "Which repository?",
    message: "You see the list of documents first. Source code is not kept.",
    choices: repositories.map(({ name, private: isPrivate }) => ({
      value: name,
      label: name,
      hint: isPrivate ? "private" : "public",
    })),
    custom: "Another repository, as owner/name",
  });
  if (!picked.ok) return err(CANCELLED);
  const name = RepositoryName.safeParse(String(picked.value).trim());
  return name.success ? ok(name.data) : err(NOT_A_REPOSITORY);
}

/** What the assessor is told above the list of documents. */
function previewText(
  { branch, commit, files, truncated }: RepositorySnapshot,
  suggested: number,
  proxy?: string,
): string {
  return [
    suggested === 0
      ? "No documents were found by name. Type the paths of the documents you want."
      : `${suggested} of ${files.length} files look like documents. Switch off what you do not need.`,
    `Branch ${shown(branch)} at commit ${commit.slice(0, 12)}.`,
    truncated ? "GitHub listed only part of this repository: it has too many files." : "",
    "Values that look like secrets are masked before anything is stored.",
    proxy === undefined ? "" : `The documents pass through ${proxy}.`,
  ]
    .filter((line) => line !== "")
    .join(" ");
}

const unlistedText = (unlisted: number) =>
  unlisted === 0
    ? ""
    : ` ${unlisted} more look like documents but do not fit in this list: type the paths of those you need.`;

/** The documents to import, chosen from the list; asked again when the choice cannot be taken. */
async function chooseDocuments(
  { store }: ActionContext,
  repository: RepositoryName,
  snapshot: RepositorySnapshot,
  proxy?: string,
): Promise<Result<RepositoryChoice>> {
  const suggested = documentsIn(snapshot.files);
  const preview = previewText(snapshot, suggested.length, proxy);
  let form = documentForm(snapshot.files, suggested);
  let problem = "";
  for (;;) {
    const filled = await store.ask({
      kind: "form",
      title: `Documents in ${repository}`,
      message: `${problem}${preview}${unlistedText(form.unlisted)}`,
      fields: form.fields,
      submitLabel: "Import",
    });
    if (!filled.ok || typeof filled.value !== "object") return err(CANCELLED);
    const chosen = form.chosen(filled.value);
    if (typeof chosen !== "string") return ok({ repository, snapshot, ...chosen });
    problem = `${chosen} `;
    form = documentForm(snapshot.files, suggested, filled.value);
  }
}

/**
 * Imports documents from a GitHub repository into the open engagement (#303), in both apps: sign
 * in, pick a repository, look over the list, import. Leaving any question ends it with nothing
 * collected.
 */
export async function importFromGithub(
  context: ActionContext,
  steps: Omit<IngestSteps, "signal">,
): Promise<void> {
  const engagement = opened(context);
  const proxy = connectorProxy([GITHUB_HOST], context.deps.env);
  const stop = (error: Parameters<typeof showError>[2]) =>
    error === CANCELLED ? undefined : showError(context, TITLE, error);
  const signedIn = await signIn<GithubReader, readonly GithubRepository[]>(
    context,
    engagement,
    {
      connector: "github",
      host: GITHUB_HOST,
      keyHelp: KEY_HELP,
      listing: "Listing the repositories the key can read",
      open: (key) => context.deps.github({ key, signal: context.work.signal }),
      accountOf: (reader) => reader.account(),
      scopesOf: (reader) => reader.repositories(),
    },
    proxy,
  );
  if (!signedIn.ok) return stop(signedIn.error);
  if (signedIn.value === null) return;
  const { reader, scopes: repositories } = signedIn.value;
  const repository = await chooseRepository(context, repositories);
  if (!repository.ok) return stop(repository.error);
  context.work.stage("Listing the files at the newest commit");
  const snapshot = await reader.snapshot(repository.value);
  if (!snapshot.ok) return stop(snapshot.error);
  const choice = await chooseDocuments(context, repository.value, snapshot.value, proxy);
  if (!choice.ok) return stop(choice.error);
  context.work.stage("Reading, checking and encrypting each document");
  const { signal, stage } = context.work;
  const parse = sandboxParser({ command: context.deps.parseCommand });
  const plan = repositoryPlan(reader, choice.value, { parse, stage });
  const request = { ...steps, ...plan, signal, proxy };
  const result = await collectDocuments(engagement, context.deps, request);
  report(context, TITLE, result, renderImportText);
}

import { aaError, type ConnectorConnected, err, ok, type Result } from "@aa/core";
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
import { collectDocuments, type RepositoryChoice } from "#src/connectors/collect.ts";
import { confirmAuthorised, connect, connectorKey } from "#src/connectors/connect.ts";
import { renderImportText } from "#src/connectors/render.ts";
import type { OpenEngagement } from "#src/engagement/session.ts";
import { shown } from "#src/output.ts";
import { CANCELLED } from "#src/prompt/prompter.ts";
import { type ActionContext, report, showError } from "#src/tui/action.ts";
import { opened } from "#src/tui/actions/opened.ts";

const TITLE = "Import from GitHub";
const NOT_A_REPOSITORY = aaError(
  "USER_INVALID_ARGUMENT",
  "Give the repository as owner/name, such as example/widgets",
);
const OTHER_ACCOUNT = aaError(
  "USER_KEY_REFUSED",
  "The key now belongs to another GitHub account than the one connected",
);
const KEY_HELP =
  "Make a fine-grained token on GitHub: Settings, Developer settings, Personal access tokens. Choose only the repositories in scope, give Contents read-only access and set an expiry date. aa cannot see what a fine-grained token may do, so check it there.";

/** Connects the engagement to GitHub, or null when the assessor said no. */
const connectGithub = (context: ActionContext, engagement: OpenEngagement, proxy?: string) =>
  connect(engagement, context.deps, {
    connector: "github",
    host: GITHUB_HOST,
    proxy,
    keyHelp: KEY_HELP,
    accountOf: (key) => context.deps.github({ key, signal: context.work.signal }).account(),
  });

async function readerFor(
  context: ActionContext,
  engagement: OpenEngagement,
  connection: ConnectorConnected,
): Promise<Result<GithubReader>> {
  const key = await connectorKey(engagement, connection, context.deps);
  return key.ok ? ok(context.deps.github({ key: key.value, signal: context.work.signal })) : key;
}

/**
 * The repositories, and the reader that listed them. The first time, the engagement is connected;
 * later, the assessor confirms again that this network is authorised before anything is asked for.
 * A saved key that no longer works can be replaced on the spot. Null when the assessor said no.
 */
async function signIn(context: ActionContext, engagement: OpenEngagement, proxy?: string) {
  const list = async (connection: ConnectorConnected, checked: boolean) => {
    const reader = await readerFor(context, engagement, connection);
    if (!reader.ok) return reader;
    // The key may have changed since it was connected, as one in a variable can.
    const account = checked ? ok(connection.account) : await reader.value.account();
    if (!account.ok) return account;
    if (account.value !== connection.account) return err(OTHER_ACCOUNT);
    context.work.stage("Listing the repositories the key can read");
    const repositories = await reader.value.repositories();
    return repositories.ok
      ? ok({ reader: reader.value, repositories: repositories.value })
      : repositories;
  };
  const connectAndList = async () => {
    const connection = await connectGithub(context, engagement, proxy);
    if (!connection.ok) return connection;
    return connection.value === null ? ok(null) : list(connection.value, true);
  };
  const connection = engagement.log.connectors.connected.get("github");
  if (connection === undefined) return connectAndList();
  const authorised = await confirmAuthorised(engagement, context.deps, proxy);
  if (!authorised.ok) return authorised;
  if (!authorised.value) return ok(null);
  const listed = await list(connection, false);
  const keyFailed =
    !listed.ok && ["USER_KEY_REFUSED", "USER_NOT_FOUND"].includes(listed.error.code);
  if (!keyFailed) return listed;
  const again = await context.deps.prompter.confirm({
    message: "The saved GitHub key did not work. Connect again with a new one?",
    help: listed.error.message,
  });
  if (!again.ok) return again;
  return again.value ? connectAndList() : ok(null);
}

async function chooseRepository(
  { store }: ActionContext,
  repositories: readonly GithubRepository[],
): Promise<Result<RepositoryName>> {
  const picked = await store.ask({
    kind: "select",
    title: "Which repository?",
    message: "Only its documents are read, and you see the list first. The code is not collected.",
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
      ? "No documents were found by name. Type the paths of the files you want."
      : `${suggested} of ${files.length} files look like documents. Switch off what you do not need.`,
    `Branch ${shown(branch)} at commit ${commit.slice(0, 12)}.`,
    truncated ? "GitHub listed only part of this repository: it has too many files." : "",
    "Values that look like secrets are masked before anything is stored.",
    proxy === undefined ? "" : `The documents pass through ${proxy}.`,
  ]
    .filter((line) => line !== "")
    .join(" ");
}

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
      message: `${problem}${preview}`,
      fields: form.fields,
      submitLabel: "Import",
    });
    if (!filled.ok || typeof filled.value !== "object") return err(CANCELLED);
    const files = form.chosen(filled.value);
    if (typeof files !== "string") return ok({ repository, snapshot, files });
    problem = `${files} `;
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
  const proxy = connectorProxy(GITHUB_HOST, context.deps.env);
  const stop = (error: Parameters<typeof showError>[2]) =>
    error === CANCELLED ? undefined : showError(context, TITLE, error);
  const signedIn = await signIn(context, engagement, proxy);
  if (!signedIn.ok) return stop(signedIn.error);
  if (signedIn.value === null) return;
  const { reader, repositories } = signedIn.value;
  const repository = await chooseRepository(context, repositories);
  if (!repository.ok) return stop(repository.error);
  context.work.stage("Listing the files at the newest commit");
  const snapshot = await reader.snapshot(repository.value);
  if (!snapshot.ok) return stop(snapshot.error);
  const choice = await chooseDocuments(context, repository.value, snapshot.value, proxy);
  if (!choice.ok) return stop(choice.error);
  context.work.stage("Reading, checking and encrypting each document");
  const { signal } = context.work;
  const request = { ...steps, ...choice.value, signal, reader, proxy };
  const result = await collectDocuments(engagement, context.deps, request);
  report(context, TITLE, result, renderImportText);
}

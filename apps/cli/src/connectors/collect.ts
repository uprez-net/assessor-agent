import {
  type AaError,
  type CollectionFinished,
  CollectionId,
  type CollectionStarted,
  errorJson,
  type ImportReport,
  isCancelled,
  ok,
  type Result,
} from "@aa/core";
import { ingestCollected, type LeftOut, sandboxParser } from "@aa/ingest";
import {
  type GithubReader,
  isLfsPointer,
  type RepositoryFile,
  type RepositoryName,
  type RepositorySnapshot,
} from "@aa/llm";
import { mediaTypeForName } from "@aa/parse";
import { type IngestSteps, indexAndEmbed } from "#src/commands/ingest.ts";
import { authorisedAsked } from "#src/connectors/connect.ts";
import { collectionRecord } from "#src/connectors/record.ts";
import type { OpenEngagement } from "#src/engagement/session.ts";
import type { CommandDeps } from "#src/program.ts";

/** The documents chosen from one repository, at the commit the assessor was shown. */
export interface RepositoryChoice {
  readonly repository: RepositoryName;
  readonly snapshot: RepositorySnapshot;
  readonly files: readonly RepositoryFile[];
}

export interface CollectRequest extends RepositoryChoice, IngestSteps {
  readonly reader: GithubReader;
  readonly proxy: string | undefined;
}

/** Where the store keeps what came from `repository`: the same path at every commit. */
export const sourceOf = (repository: RepositoryName): string => `github.com/${repository}`;

/**
 * Reads one document, or says why it alone is left out. Any other failure, such as a revoked key,
 * ends the run. So does a document that is not found because the key lost the whole repository,
 * which GitHub answers in the same way.
 */
async function readDocument(
  { reader, repository }: CollectRequest,
  file: RepositoryFile,
): Promise<Result<Uint8Array | LeftOut>> {
  const read = await reader.document(repository, file);
  if (read.ok) return isLfsPointer(read.value) ? ok({ leftOut: "in_git_lfs" }) : read;
  if (read.error.code === "SECURITY_LIMIT_EXCEEDED") return ok({ leftOut: "input_too_large" });
  if (read.error.code !== "USER_NOT_FOUND") return read;
  const reached = await reader.reach(repository);
  return reached.ok ? ok({ leftOut: "unreadable" }) : reached;
}

/**
 * Collects the chosen documents (Amendment A8): recorded before the first is asked for, each taken
 * from memory through the normal ingest, then a record of the collection is stored as evidence of
 * its own and the audit log told how it ended. One cut off in between stays marked partial. A
 * provider that fails part way ends the run, keeps what is done, and is named in the report.
 */
export async function collectDocuments(
  opened: OpenEngagement,
  deps: CommandDeps,
  request: CollectRequest,
): Promise<Result<ImportReport>> {
  const { repository, snapshot, files, proxy } = request;
  const source = sourceOf(repository);
  const started: CollectionStarted = {
    collectionId: CollectionId.generate(),
    connector: "github",
    source,
    version: snapshot.commit,
    documents: files.map(({ path }) => path),
    authorised: authorisedAsked(opened),
    ...(proxy !== undefined && { proxy }),
  };
  const startedAt = deps.clock.now().toString();
  const recorded = await opened.log.append("assessor", {
    action: "connector.collection_started",
    payload: started,
  });
  if (!recorded.ok) return recorded;

  let failure: AaError | undefined;
  const run = {
    store: opened.store,
    log: opened.log,
    parse: sandboxParser({ command: deps.parseCommand }),
    claimMediaType: mediaTypeForName,
    clock: deps.clock,
    suppliedBy: `GitHub ${repository} at commit ${snapshot.commit.slice(0, 12)}`,
  };
  const collected = await ingestCollected({
    ...run,
    signal: request.signal,
    onProgress: ({ done, total }) => request.onProgress(done, total),
    documents: files.map((file) => ({
      path: `${source}/${file.path}`,
      read: async () => {
        const read = await readDocument(request, file);
        if (!read.ok) failure = read.error;
        return read;
      },
    })),
  });
  if (!collected.ok) return collected;
  const { report, masked } = collected.value;
  const finished: CollectionFinished = {
    collectionId: started.collectionId,
    complete: report.complete,
    stored: report.stored,
    unchanged: report.unchanged,
    notStored: report.problems
      .filter(({ status }) => status === "not_stored")
      .map(({ path }) => path.slice(source.length + 1)),
    masked,
  };
  const collection = { ...started, ...finished, startedAt };
  const text = collectionRecord(collection, request, report.problems);
  const kept = await ingestCollected({
    ...run,
    documents: [
      {
        path: `${source}/collection record ${startedAt.replaceAll(":", "-")}.md`,
        read: () => Promise.resolve(ok(new TextEncoder().encode(text))),
      },
    ],
  });
  if (!kept.ok) return kept;
  const ended = await opened.log.append("assessor", {
    action: "connector.collection_finished",
    payload: finished,
  });
  if (!ended.ok) return ended;
  const ingest = await indexAndEmbed(opened, deps, request, report);
  if (!ingest.ok) return ingest;
  const stoppedBy =
    !report.complete && failure !== undefined && !isCancelled(failure)
      ? { stoppedBy: errorJson(failure) }
      : {};
  return ok({ collection, ingest: ingest.value, ...stoppedBy });
}

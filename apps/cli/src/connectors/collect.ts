import {
  type AaError,
  type CollectionFinished,
  CollectionId,
  type CollectionStarted,
  type Connector,
  errorJson,
  type ImportReport,
  isCancelled,
  ok,
  type Result,
} from "@aa/core";
import { type CollectedDocument, ingestCollected, sandboxParser } from "@aa/ingest";
import { mediaTypeForName } from "@aa/parse";
import { type IngestSteps, indexAndEmbed } from "#src/commands/ingest.ts";
import { authorisedAsked } from "#src/connectors/connect.ts";
import { collectionRecord } from "#src/connectors/record.ts";
import type { OpenEngagement } from "#src/engagement/session.ts";
import type { CommandDeps } from "#src/program.ts";

/** One document to collect: its path under the source, and how to read it into memory. */
export interface PlannedDocument extends CollectedDocument {
  /** What the record says of it beside its path, asked once it has been read. */
  readonly note: () => string;
}

/** What one import collects, whichever provider it comes from. */
export interface CollectionPlan {
  readonly connector: Connector;
  /** Where the store keeps it, such as `github.com/owner/repo`: the same at every import. */
  readonly source: string;
  /** The exact version collected, such as a commit, or the time it was read. */
  readonly version: string;
  /** Who supplied the evidence, as the store says it. */
  readonly suppliedBy: string;
  /** What the record says was and was not collected, in a sentence. */
  readonly about: string;
  /** What else the record says, one line each. */
  readonly facts: readonly string[];
  readonly documents: readonly PlannedDocument[];
}

export interface CollectRequest extends CollectionPlan, IngestSteps {
  readonly proxy: string | undefined;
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
  const { connector, source, version, documents, suppliedBy, proxy } = request;
  const started: CollectionStarted = {
    collectionId: CollectionId.generate(),
    connector,
    source,
    version,
    documents: documents.map(({ path }) => path),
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
    suppliedBy,
  };
  const collected = await ingestCollected({
    ...run,
    signal: request.signal,
    onProgress: ({ done, total }) => request.onProgress(done, total),
    documents: documents.map((document) => ({
      path: `${source}/${document.path}`,
      read: async () => {
        const read = await document.read();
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

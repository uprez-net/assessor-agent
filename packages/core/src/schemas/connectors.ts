import { z } from "zod";
import { Connector } from "#src/constants.ts";
import { AaErrorJson } from "#src/errors.ts";
import { CollectionId } from "#src/ids.ts";
import { IngestReport } from "#src/schemas/ingest.ts";
import { ApiKeyEnvVar } from "#src/schemas/model-provider.ts";
import { Count, IsoInstant, oneLineText } from "#src/schemas/records.ts";

/**
 * Collecting evidence from a client's provider (Amendment A8; decision 0015): what an engagement
 * is connected to, and what each collection asked for and got. The audit log keeps these, sealed.
 */

/** Where a connector's key is found; never the key itself. */
export const ConnectorKeySource = z.discriminatedUnion("from", [
  z.strictObject({ from: z.literal("keychain") }),
  z.strictObject({ from: z.literal("env"), variable: ApiKeyEnvVar }),
]);
export type ConnectorKeySource = z.infer<typeof ConnectorKeySource>;

/** The most documents one collection asks for. */
export const MAX_COLLECTED_DOCUMENTS = 200;

/** Paths of a collection's documents, as its source names them. */
const DocumentPaths = z.array(z.string().min(1).max(4_096)).max(MAX_COLLECTED_DOCUMENTS);

/** What was collected from, as the provider names it, such as `github.com/owner/repo`. */
export const CollectionSource = oneLineText(400);

/** The assessor's consent: which provider, as whom, and where the key is. */
export const ConnectorConnected = z.strictObject({
  connector: Connector,
  account: oneLineText(200),
  key: ConnectorKeySource,
  /** The assessor confirmed that this computer and network are authorised; false for NC, not asked. */
  authorised: z.boolean(),
});
export type ConnectorConnected = z.infer<typeof ConnectorConnected>;

/** A collection about to start, recorded before its first request. */
export const CollectionStarted = z.strictObject({
  collectionId: CollectionId,
  connector: Connector,
  source: CollectionSource,
  /** The exact version collected, such as a commit. */
  version: oneLineText(200),
  /** The path of each document asked for, so a gap is known however the collection ended. */
  documents: DocumentPaths,
  authorised: z.boolean(),
  /** The proxy the requests go through, by host; absent for none. */
  proxy: oneLineText(300).optional(),
});
export type CollectionStarted = z.infer<typeof CollectionStarted>;

/** How a collection ended. `complete` is false when it was stopped, cut short or failed. */
export const CollectionFinished = z.strictObject({
  collectionId: CollectionId,
  complete: z.boolean(),
  stored: Count,
  unchanged: Count,
  /** Documents that could not be read, or were left out, as one that holds a secret is. */
  notStored: DocumentPaths,
  /** Values that looked like secrets and were masked before storage. */
  masked: Count,
});
export type CollectionFinished = z.infer<typeof CollectionFinished>;

/** A collection as the assessor is shown it. */
export const CollectionReport = z.strictObject({
  ...CollectionStarted.shape,
  ...CollectionFinished.shape,
  startedAt: IsoInstant,
});
export type CollectionReport = z.infer<typeof CollectionReport>;

/** What an import came to: the collection, what the ingest did, and what cut it short, if anything. */
export const ImportReport = z.strictObject({
  collection: CollectionReport,
  ingest: IngestReport,
  stoppedBy: AaErrorJson.optional(),
});
export type ImportReport = z.infer<typeof ImportReport>;

/** What the audit log says of an engagement's connectors. */
export interface ConnectorState {
  readonly connected: ReadonlyMap<Connector, ConnectorConnected>;
  /**
   * The collections that did not finish, each with its documents that no later one has collected.
   * One goes when none are left, or when the assessor accepts it.
   */
  readonly partial: ReadonlyMap<CollectionId, CollectionStarted>;
}

export const NO_CONNECTORS: ConnectorState = { connected: new Map(), partial: new Map() };

/** The connector events of the audit log, by what they change here. */
export type ConnectorEvent =
  | { readonly action: "connector.connected"; readonly payload: ConnectorConnected }
  | { readonly action: "connector.disconnected"; readonly payload: { connector: Connector } }
  | { readonly action: "connector.collection_started"; readonly payload: CollectionStarted }
  | { readonly action: "connector.collection_finished"; readonly payload: CollectionFinished }
  | {
      readonly action: "connector.partial_accepted";
      readonly payload: { collectionId: CollectionId };
    };

/** `partial` without the collection `id`. */
const withoutCollection = (partial: ConnectorState["partial"], id: CollectionId) =>
  new Map([...partial].filter(([other]) => other !== id));

/** `partial` once a collection has finished: what it collected is no longer missing from any. */
function afterFinished(
  partial: ConnectorState["partial"],
  { collectionId, notStored }: CollectionFinished,
) {
  const done = partial.get(collectionId);
  if (done === undefined) return partial;
  const collected = new Set(done.documents).difference(new Set(notStored));
  const left = [...withoutCollection(partial, collectionId)].map(
    ([other, started]): [CollectionId, CollectionStarted] => {
      if (started.source !== done.source) return [other, started];
      const documents = started.documents.filter((path) => !collected.has(path));
      return [other, { ...started, documents }];
    },
  );
  return new Map(left.filter(([, { documents }]) => documents.length > 0));
}

/** `state` after one audit event; any event that is not a connector's leaves it as it is. */
export function connectorsAfter(
  state: ConnectorState,
  event: ConnectorEvent | { readonly action: string; readonly payload: unknown },
): ConnectorState {
  const { action, payload } = event as ConnectorEvent;
  switch (action) {
    case "connector.connected":
      return { ...state, connected: new Map(state.connected).set(payload.connector, payload) };
    case "connector.disconnected":
      return {
        ...state,
        connected: new Map([...state.connected].filter(([name]) => name !== payload.connector)),
      };
    case "connector.collection_started":
      return { ...state, partial: new Map(state.partial).set(payload.collectionId, payload) };
    case "connector.collection_finished":
      return payload.complete
        ? { ...state, partial: afterFinished(state.partial, payload) }
        : state;
    case "connector.partial_accepted":
      return { ...state, partial: withoutCollection(state.partial, payload.collectionId) };
    default:
      return state;
  }
}

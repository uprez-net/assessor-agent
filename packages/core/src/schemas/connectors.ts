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
  documents: Count,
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
  /** Documents that could not be read, or were left out because they hold a secret. */
  notStored: Count,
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
  /** By source, the newest collection that did not finish, until one of that source does. */
  readonly partial: ReadonlyMap<string, CollectionStarted>;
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

/** `map` without the collection `id`. */
const withoutCollection = (map: ConnectorState["partial"], id: CollectionId) =>
  new Map([...map].filter(([, started]) => started.collectionId !== id));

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
      return { ...state, partial: new Map(state.partial).set(payload.source, payload) };
    case "connector.collection_finished":
      return payload.complete
        ? { ...state, partial: withoutCollection(state.partial, payload.collectionId) }
        : state;
    case "connector.partial_accepted":
      return { ...state, partial: withoutCollection(state.partial, payload.collectionId) };
    default:
      return state;
  }
}

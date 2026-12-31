import type { ApiKey, CloudCategory, Connector, RequestSigningPort, Result } from "@aa/core";
import type { CallValues } from "#src/connectors/calls.ts";

/** The connectors that read an account's settings and logs rather than a repository. */
export type CloudConnector = Exclude<Connector, "github">;

/** Times as the provider's logs are asked for: from `from` up to `to`. */
export interface TimeRange {
  readonly from: Temporal.Instant;
  readonly to: Temporal.Instant;
}

/** One thing a key can read from: a team, a project, a Region or a subscription. */
export interface CloudScope {
  readonly label: string;
  /** Where its documents are kept in the store, such as `vercel.com/example`. */
  readonly source: string;
  /** What its calls are asked with, such as the project's id. */
  readonly values: Readonly<Record<string, string>>;
}

/** What a key can read from, and whether the provider had more than was listed. */
export interface CloudScopes {
  readonly scopes: readonly CloudScope[];
  readonly cut: boolean;
}

/** What a read's values may depend on. */
export interface ReadAt extends TimeRange {
  /** The values of the scope that was picked, such as its project id. */
  readonly scope: Readonly<Record<string, string>>;
}

/** The values of the next page; "unreachable" when there is one that cannot be asked for. */
export type NextPage = CallValues | "unreachable" | undefined;

/** One listing: which call, what to ask, where its items are and how the next page is asked for. */
export interface Listing<Call extends string = string> {
  readonly call: Call;
  readonly values?: (at: ReadAt) => CallValues;
  /** Where the items are in the reply (see `found`); the reply is the one item without it. */
  readonly list?: string;
  /** Where an item's own id is, for a listing whose pages may overlap. */
  readonly id?: string;
  /** False for an item that is not of the scope that was picked. */
  readonly keep?: (item: unknown, at: ReadAt) => boolean;
  /** What asks for the page after `reply`; `undefined` when it was the last. */
  readonly next?: (reply: unknown, items: readonly unknown[]) => NextPage;
}

/** A listing whose every item is asked about in turn, such as each bucket. */
export interface Parent<Call extends string = string> extends Listing<Call> {
  /** The values each item gives the calls under it. */
  readonly as: (item: unknown) => CallValues;
  /** What each line under it starts with, as a field (see `fieldText`). */
  readonly label: string;
}

/** One document a cloud connector can make: a listing, one line for each item. */
export interface CloudRead<Call extends string = string> extends Listing<Call> {
  /** Its path under the scope's source, such as `identity/members.txt`. */
  readonly path: string;
  readonly title: string;
  readonly category: CloudCategory;
  /** True for a log, which is asked for by time. */
  readonly ranged?: true;
  /**
   * For a log the provider keeps for a while only, for a time that depends on the plan: how many
   * hours back it is asked for at most, longest first. When the provider refuses the range, the
   * next shorter one is asked for.
   */
  readonly keptHours?: readonly number[];
  /**
   * Why the provider does not offer this read to the scope, such as a feature of a higher plan; the
   * document then says so, and nothing is asked.
   */
  readonly notOffered?: (at: ReadAt) => string | undefined;
  /**
   * For a log of what an application did, which can hold personal data (decision 0016): the name
   * of its own switch in the import form, off until the assessor turns it on.
   */
  readonly ownSwitch?: string;
  /** Said in the document's head, such as how long the provider keeps it. */
  readonly note?: string;
  /** Said in place of lines when the provider listed nothing; a general line when not given. */
  readonly empty?: string;
  readonly each?: readonly Parent<Call>[];
  /** The only fields kept; anything else in the reply is dropped as it is read. */
  readonly fields: readonly string[];
}

/** One document's text, and whether the provider had more than was read. */
export interface CloudDocument {
  readonly bytes: Uint8Array;
  readonly cut: boolean;
}

/** What the cloud import reads: nothing here changes anything at the provider. */
export interface CloudReader {
  /** Whose key it is; a key known to reach further than it must is refused. */
  account(): Promise<Result<string>>;
  scopes(): Promise<Result<CloudScopes>>;
  readonly reads: readonly CloudRead[];
  document(read: CloudRead, scope: CloudScope, range: TimeRange): Promise<Result<CloudDocument>>;
}

export interface CloudReaderOptions {
  readonly key: ApiKey;
  readonly signing: RequestSigningPort;
  readonly now: () => Temporal.Instant;
  readonly signal?: AbortSignal | undefined;
}

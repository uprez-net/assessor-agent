import { type AaError, aaError, err, ok, type Result } from "@aa/core";
import { cancellableSleep } from "#src/call.ts";
import {
  type CallValues,
  type ConnectorTable,
  NOT_SET,
  RANGE_REFUSED,
} from "#src/connectors/calls.ts";
import { fieldParts, fieldText, found, textAt } from "#src/connectors/cloud/fields.ts";
import type {
  CloudDocument,
  CloudRead,
  Listing,
  NextPage,
  ReadAt,
} from "#src/connectors/cloud/types.ts";
import {
  type Authorise,
  COLLECTION_STOPPED,
  type ConnectorReply,
  connectorGet,
} from "#src/connectors/request.ts";

/** Asks one call of a provider and gives its reply, read as plain data. */
export type Ask = (call: string, values: CallValues) => Promise<Result<unknown>>;

/** The most lines, pages and parents one document takes; past them it says that it was cut off. */
const MAX_ITEMS = 5_000;
const MAX_PAGES = 100;
const MAX_PARENTS = 500;

/** How long to wait after each rate limit before the call is made again. */
const WAITS_MS = [1_000, 3_000, 9_000];

const UNREADABLE = (provider: string) =>
  aaError("INTERNAL_CONNECTOR_FAILED", `${provider}'s answer could not be read`);

/** A reply's bytes as JSON. */
export function jsonOf(provider: string, { bytes }: ConnectorReply): Result<unknown> {
  try {
    return ok(JSON.parse(new TextDecoder("utf-8", { fatal: true }).decode(bytes)));
  } catch {
    return err(UNREADABLE(provider));
  }
}

export interface AskOptions {
  /** Absent for asking for a token, which needs no sign-in. */
  readonly authorise?: Authorise;
  readonly signal?: AbortSignal | undefined;
  /** Reads a reply; JSON when not given. */
  readonly read?: (provider: string, reply: ConnectorReply) => Result<unknown>;
  readonly waitsMs?: readonly number[];
}

/**
 * Asks the calls of one table, and no others: a name it does not have is refused before anything is
 * sent. Asks again after a wait when the provider says to slow down.
 */
export function asker<Call extends string>(
  table: ConnectorTable<Call>,
  { authorise, signal, read = jsonOf, waitsMs = WAITS_MS }: AskOptions,
): Ask {
  return async (name, values) => {
    const call = name as Call;
    for (const wait of [...waitsMs, undefined]) {
      const reply = await connectorGet(table, { call, values, authorise, signal });
      if (reply.ok) return read(table.provider, reply.value);
      if (reply.error.code !== "INTERNAL_CONNECTOR_LIMITED" || wait === undefined) return reply;
      await cancellableSleep(wait, signal);
      if (signal?.aborted === true) return err(COLLECTION_STOPPED);
    }
    return err(UNREADABLE(table.provider));
  };
}

/** Failures about one thing that was asked for; any other ends the document. */
const aboutOne = ({ code }: AaError) => code === "USER_ACCESS_REFUSED" || code === "USER_NOT_FOUND";

const lineOf = (labels: readonly string[], ...fields: readonly string[]) =>
  [...labels, ...fields].join("; ");

/** Collects the lines of one document. */
class Lines {
  readonly lines: string[] = [];
  cut = false;

  /** False once the document is full. */
  add(line: string): boolean {
    if (this.lines.length >= MAX_ITEMS) this.cut = true;
    else this.lines.push(line);
    return !this.cut;
  }
}

/** Every page's items, handed to `take` until it says stop. */
async function pages(
  ask: Ask,
  listing: Listing,
  { at, values }: { readonly at: ReadAt; readonly values: CallValues },
  take: (item: unknown) => Promise<Result<boolean>>,
): Promise<Result<boolean>> {
  const asked = { ...values, ...listing.values?.(at) };
  const seen = new Set<string>();
  /** True for an item that an earlier page gave too. */
  const isRepeat = (item: unknown) => {
    const id = listing.id === undefined ? undefined : textAt(item, listing.id);
    if (id === undefined) return false;
    const known = seen.has(id);
    seen.add(id);
    return known;
  };
  let page: NextPage = {};
  for (let count = 0; page !== undefined; count += 1) {
    if (count === MAX_PAGES || page === "unreachable") return ok(false);
    const reply = await ask(listing.call, { ...asked, ...page });
    if (!reply.ok) return reply;
    const items = listing.list === undefined ? [reply.value] : found(reply.value, listing.list);
    const fresh = items.filter((item) => !isRepeat(item));
    for (const item of fresh) {
      if (listing.keep?.(item, at) === false) continue;
      const more = await take(item);
      if (!more.ok || !more.value) return more;
    }
    page = listing.next?.(reply.value, items);
    // A page that only repeats what came before would be asked for again for ever.
    if (page !== undefined && items.length > 0 && fresh.length === 0) return ok(false);
  }
  return ok(true);
}

/** The items of one listing, and whether the provider had more than was read. */
export interface Listed {
  readonly items: readonly unknown[];
  readonly cut: boolean;
}

/** Every item of one listing, up to the most a document takes. */
export async function listAll(
  ask: Ask,
  listing: Listing,
  scope: Readonly<Record<string, string>> = {},
): Promise<Result<Listed>> {
  const items: unknown[] = [];
  const epoch = Temporal.Instant.fromEpochMilliseconds(0);
  const at = { from: epoch, to: epoch, scope };
  const done = await pages(ask, listing, { at, values: {} }, async (item) => {
    if (items.length >= MAX_ITEMS) return ok(false);
    items.push(item);
    return ok(true);
  });
  return done.ok ? ok({ items, cut: !done.value }) : done;
}

/** Reads what one document lists, under each of its parents in turn. */
async function listInto(
  lines: Lines,
  ask: Ask,
  read: CloudRead,
  at: ReadAt,
): Promise<Result<void>> {
  const walk = async (
    depth: number,
    values: CallValues,
    labels: readonly string[],
  ): Promise<Result<boolean>> => {
    const parent = read.each?.[depth];
    let items = 0;
    const done = await pages(ask, parent ?? read, { at, values }, async (item) => {
      items += 1;
      if (parent === undefined) {
        const fields = read.fields.map((field) => fieldText(item, field));
        const given = fields.filter((field) => field !== undefined);
        if (given.length === 0)
          return ok(labels.length === 0 || lines.add(lineOf(labels, "not set")));
        return ok(lines.add(lineOf(labels, ...given)));
      }
      if (items > MAX_PARENTS) lines.cut = true;
      if (lines.cut) return ok(false);
      const label = fieldText(item, parent.label);
      const under = label === undefined ? labels : [...labels, label];
      return walk(depth + 1, { ...values, ...parent.as(item) }, under);
    });
    if (done.ok) {
      if (!done.value) lines.cut = true;
      // A person with no second factor, say, is worth a line of their own.
      if (items === 0 && labels.length > 0) return ok(lines.add(lineOf(labels, "none")));
      return done;
    }
    // One bucket that has no policy, or may not be read, is a line; the rest go on.
    if (labels.length === 0 || !aboutOne(done.error)) return done;
    const why = done.error === NOT_SET ? "not set" : "could not be read with this key";
    return ok(lines.add(lineOf(labels, why)));
  };
  const walked = await walk(0, {}, []);
  return walked.ok ? ok(undefined) : walked;
}

/** What a document says it is about, above its lines. */
export interface DocumentHead {
  readonly provider: string;
  readonly source: string;
}

/** `at`, starting no earlier than `hours` back from its end. */
function keptRange(at: ReadAt, hours: number | undefined): ReadAt {
  if (hours === undefined) return at;
  const kept = at.to.subtract({ hours });
  return Temporal.Instant.compare(at.from, kept) < 0 ? { ...at, from: kept } : at;
}

/**
 * The lines of one document, and the range they cover. A log the provider keeps for a while only is
 * asked for over shorter ranges in turn while the provider refuses the range before any line came.
 */
async function linesOfRead(
  ask: Ask,
  read: CloudRead,
  asked: ReadAt,
): Promise<Result<{ lines: Lines; at: ReadAt }>> {
  const steps = read.keptHours ?? [undefined];
  for (const [index, hours] of steps.entries()) {
    const at = keptRange(asked, hours);
    const lines = new Lines();
    const listed = await listInto(lines, ask, read, at);
    if (listed.ok) return ok({ lines, at });
    const shorter = index < steps.length - 1 && lines.lines.length === 0;
    if (listed.error === RANGE_REFUSED && shorter) continue;
    if (listed.error !== NOT_SET) return listed;
    lines.add("not set");
    return ok({ lines, at });
  }
  return err(RANGE_REFUSED);
}

/**
 * One document: what was asked, which fields were kept, then a line for each item. The same
 * settings give the same bytes, so an import that finds nothing new stores nothing new.
 */
export async function cloudDocument(
  ask: Ask,
  read: CloudRead,
  asked: ReadAt,
  { provider, source }: DocumentHead,
): Promise<Result<CloudDocument>> {
  const why = read.notOffered?.(asked);
  if (why !== undefined) {
    const text = [`${provider}: ${read.title}`, `Source: ${source}`, "Not asked", "", why, ""];
    return ok({ bytes: new TextEncoder().encode(text.join("\n")), cut: false });
  }
  const done = await linesOfRead(ask, read, asked);
  if (!done.ok) return done;
  const { lines, at } = done.value;
  const fields = read.fields.map((field) => fieldParts(field).name).join(", ");
  const text = [
    `${provider}: ${read.title}`,
    `Source: ${source}`,
    `Read with: ${[...(read.each ?? []), read].map(({ call }) => call).join(", then ")}`,
    ...(read.ranged === true ? [`Time range asked for: ${at.from} to ${at.to}`] : []),
    ...(read.note === undefined ? [] : [read.note]),
    `Fields kept, left out of a line where the provider gave none: ${fields}`,
    `Lines: ${lines.lines.length}${lines.cut ? ", cut off here: the provider has more" : ""}`,
    "",
    ...(lines.lines.length === 0 ? [read.empty ?? "The provider listed nothing."] : lines.lines),
    "",
  ].join("\n");
  return ok({ bytes: new TextEncoder().encode(text), cut: lines.cut });
}

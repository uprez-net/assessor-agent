import { type AaError, aaError, err, ok, type Result } from "@aa/core";

/** A read the provider takes as a POST (decision 0015): what its body may hold. */
export interface PostedRead {
  /** Sent as a web form; JSON otherwise. */
  readonly form?: true;
  /** What every such body says, such as the operation or the one list of fields asked for. */
  readonly fixed?: Readonly<Record<string, string | readonly string[]>>;
  /** What else the caller may give. */
  readonly values?: readonly string[];
}

/**
 * One read a connector may make (decision 0015). Code names the call and gives values for its
 * parts; it never gives a URL, so an address outside the table cannot be asked for.
 */
export interface ConnectorCall {
  /** The path, with a `{name}` for each part the caller gives: `/repos/{owner}/{repo}/readme`. */
  readonly path: string;
  /** Query parameters every such call has, such as the API version. */
  readonly fixedQuery?: Readonly<Record<string, string>>;
  /** The query parameters the caller may give. */
  readonly query?: readonly string[];
  /** Headers of this call alone, such as the operation where a provider names it in one. */
  readonly headers?: Readonly<Record<string, string>>;
  /** Set when the read is sent as a POST; a GET otherwise. */
  readonly post?: PostedRead;
  /** The most its reply may weigh. */
  readonly maxBytes: number;
  /** What a status means for this call, where it says more than it does for any other. */
  readonly statuses?: Readonly<Record<number, AaError>>;
}

/** What a refusal is about, when a provider's status alone does not say. */
export type Refusal = "key" | "access" | "limit" | "not-set" | undefined;

/** What it means when a refusal only says that a setting was never made. */
export const NOT_SET = aaError("USER_NOT_FOUND", "This is not set");

/**
 * What it means when a log's provider refuses the time range asked for, as one that keeps its log
 * for a while only does for a range that starts before what it kept.
 */
export const RANGE_REFUSED = aaError(
  "INTERNAL_CONNECTOR_FAILED",
  "The provider did not take the time range asked for (status 400)",
);

/** Everything one connector may ask of one https origin of its provider, by name. */
export interface ConnectorTable<Name extends string = string> {
  /** The provider's name, as shown to the assessor. */
  readonly provider: string;
  readonly origin: `https://${string}`;
  /** Fixed headers, such as the API version. */
  readonly headers: Readonly<Record<string, string>>;
  readonly calls: Readonly<Record<Name, ConnectorCall>>;
  /** Reads a refusal's first words, for a provider that uses one status for several things. */
  readonly refusal?: (status: number, body: string) => Refusal;
}

/** The values for a call's `{name}` parts, its query (both text) and its body. */
export type CallValues = Readonly<Record<string, unknown>>;

/** A request as it will be sent, apart from the headers that sign it. */
export interface OutgoingRequest {
  readonly method: "GET" | "POST";
  readonly url: string;
  readonly headers: Readonly<Record<string, string>>;
  readonly body?: string;
}

export const NOT_LISTED = aaError(
  "SECURITY_CONNECTOR_REFUSED",
  "A connector asked for something outside its list of allowed calls",
);

const PATH_PART = /\{(\w+)\}/g;
/** Room for the page tokens of every provider. */
const MAX_VALUE_LENGTH = 8192;

/** A value that stays the one part of a URL it is put in: never empty, and no `.` or `..` step. */
const isPart = (value: unknown): value is string =>
  typeof value === "string" &&
  value !== "" &&
  !value.split(/[/\\]/).some((step) => step === "." || step === "..") &&
  value.length <= MAX_VALUE_LENGTH &&
  value.isWellFormed();

const bodyOf = ({ form, fixed }: PostedRead, given: Readonly<Record<string, unknown>>) => {
  const all = { ...given, ...fixed };
  if (form !== true) return JSON.stringify(all);
  const pairs = Object.entries(all).map(([key, value]): [string, string] => [key, String(value)]);
  return new URLSearchParams(pairs).toString();
};

/**
 * The request for the call `name` with `values` filled in, each one encoded so that it cannot reach
 * past its own part. Refused: a call the table does not have, a value missing for the path, and a
 * value for anything the call does not list.
 */
export function callRequest<Name extends string>(
  table: ConnectorTable<Name>,
  name: Name,
  values: CallValues,
): Result<OutgoingRequest> {
  const call = Object.hasOwn(table.calls, name) ? table.calls[name] : undefined;
  if (call === undefined || !table.origin.startsWith("https://")) return err(NOT_LISTED);
  const inPath = new Set([...call.path.matchAll(PATH_PART)].map((match) => match[1] as string));
  const given = new Map(Object.entries(values));
  if ([...inPath].some((part) => !isPart(given.get(part)))) return err(NOT_LISTED);
  const query = new URLSearchParams(call.fixedQuery);
  const body: Record<string, unknown> = {};
  for (const [key, value] of given) {
    if (inPath.has(key)) continue;
    if (call.query?.includes(key) === true && isPart(value)) query.set(key, value);
    else if (call.post?.values?.includes(key) === true) body[key] = value;
    else return err(NOT_LISTED);
  }
  const path = call.path.replace(PATH_PART, (_, part: string) =>
    encodeURIComponent(given.get(part) as string),
  );
  const url = `${table.origin}${path}${query.size === 0 ? "" : `?${query}`}`;
  const headers = { ...table.headers, ...call.headers };
  if (call.post === undefined) return ok({ method: "GET", url, headers });
  const type = call.post.form === true ? "application/x-www-form-urlencoded" : "application/json";
  return ok({
    method: "POST",
    url,
    headers: { "content-type": type, ...headers },
    body: bodyOf(call.post, body),
  });
}

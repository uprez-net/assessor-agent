import { type AaError, aaError, err, ok, type Result } from "@aa/core";

/**
 * One read a connector may make (decision 0015). Code names the call and gives values for its
 * parts; it never gives a URL, so an address outside the table cannot be asked for.
 */
export interface ConnectorCall {
  /** The path, with a `{name}` for each part the caller gives: `/repos/{owner}/{repo}/readme`. */
  readonly path: string;
  /** The query parameters the caller may give. */
  readonly query?: readonly string[];
  /** The most its reply may weigh. */
  readonly maxBytes: number;
  /** What a status means for this call, where it says more than it does for any other. */
  readonly statuses?: Readonly<Record<number, AaError>>;
}

/** Everything one connector may ask of its provider: one https origin, and its GET calls by name. */
export interface ConnectorTable<Name extends string = string> {
  /** The provider's name, as shown to the assessor. */
  readonly provider: string;
  readonly origin: `https://${string}`;
  /** Fixed headers, such as the API version. */
  readonly headers: Readonly<Record<string, string>>;
  readonly calls: Readonly<Record<Name, ConnectorCall>>;
}

/** The values for a call's `{name}` parts and its query. */
export type CallValues = Readonly<Record<string, string>>;

const NOT_LISTED = aaError(
  "SECURITY_CONNECTOR_REFUSED",
  "A connector asked for something outside its list of allowed calls",
);

const PATH_PART = /\{(\w+)\}/g;
const MAX_VALUE_LENGTH = 1024;

/** A value that stays the one part of a URL it is put in: never empty, and no `.` or `..` step. */
const isPart = (value: string | undefined): value is string =>
  value !== undefined &&
  value !== "" &&
  !value.split(/[/\\]/).some((step) => step === "." || step === "..") &&
  value.length <= MAX_VALUE_LENGTH &&
  value.isWellFormed();

/**
 * The address of the call `name` with `values` filled in, each one encoded so that it cannot reach
 * past its own part. Refused: a call the table does not have, a value missing for the path, and a
 * value for anything the call does not list.
 */
export function callUrl<Name extends string>(
  table: ConnectorTable<Name>,
  name: Name,
  values: CallValues,
): Result<string> {
  const call = Object.hasOwn(table.calls, name) ? table.calls[name] : undefined;
  if (call === undefined || !table.origin.startsWith("https://")) return err(NOT_LISTED);
  const inPath = new Set([...call.path.matchAll(PATH_PART)].map((match) => match[1] as string));
  const given = new Map(Object.entries(values));
  if ([...inPath].some((part) => !isPart(given.get(part)))) return err(NOT_LISTED);
  const query = new URLSearchParams();
  for (const [key, value] of given) {
    if (inPath.has(key)) continue;
    if (call.query?.includes(key) !== true || !isPart(value)) return err(NOT_LISTED);
    query.set(key, value);
  }
  const path = call.path.replace(PATH_PART, (_, part: string) =>
    encodeURIComponent(given.get(part) as string),
  );
  return ok(`${table.origin}${path}${query.size === 0 ? "" : `?${query}`}`);
}

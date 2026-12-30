/** The value of `key` in one JSON object; undefined for anything else. */
const own = (value: unknown, key: string): unknown =>
  typeof value === "object" && value !== null && Object.hasOwn(value, key)
    ? (value as Record<string, unknown>)[key]
    : undefined;

/**
 * Everything at a dotted `path` in a reply. A list on the way is looked through, item by item, and
 * `*` is every value of an object, so `zones.*.servers` is every server of every zone.
 */
export function found(value: unknown, path: string): unknown[] {
  const each = (from: unknown): unknown[] => (Array.isArray(from) ? from.flatMap(each) : [from]);
  return (path === "" ? [] : path.split("."))
    .reduce<unknown[]>(
      (at, key) =>
        at.flatMap(each).flatMap((item) => {
          if (key !== "*") return [own(item, key)];
          return typeof item === "object" && item !== null ? Object.values(item) : [];
        }),
      [value],
    )
    .flatMap(each)
    .filter((item) => item !== undefined && item !== null && item !== "");
}

/** The one text or number at `path`, as text. */
export function textAt(value: unknown, path: string): string | undefined {
  const [first] = found(value, path);
  return typeof first === "string" || typeof first === "number" ? String(first) : undefined;
}

/**
 * How a value is drawn, after `@` in a field: an epoch in ms or s, percent-encoded text, the names in
 * an object, or an address without its path and query, which may hold a secret.
 */
const FORMS: Readonly<Record<string, (value: unknown) => unknown>> = {
  ms: (value) => instant(value, 1),
  s: (value) => instant(value, 1000),
  uri: (value) => decoded(String(value)),
  host: (value) => URL.parse(String(value))?.origin ?? "an address that could not be read",
  names: (value) => (typeof value === "object" && value !== null ? Object.keys(value) : value),
};

/** An epoch in units of `ms` as a time; anything else as the provider gave it. */
function instant(value: unknown, ms: number): unknown {
  const at = new Date(Number(value) * ms);
  return Number.isNaN(at.getTime()) ? value : at.toISOString();
}

function decoded(text: string): string {
  try {
    return decodeURIComponent(text);
  } catch {
    return text;
  }
}

const drawn = (value: unknown): string =>
  typeof value === "object" && value !== null ? JSON.stringify(value) : String(value);

/** Kept to one line, so that each item stays one line whatever a name holds. */
const oneLine = (text: string) => text.replace(/\p{Cc}+|\p{Zl}|\p{Zp}/gu, " ").trim();

/** `name=path@form` as its parts; the name is the path when none is given. */
export function fieldParts(field: string): { name: string; path: string; form?: string } {
  const [, given, path = "", form] = /^(?:([^=]+)=)?([^@]*)(?:@(\w+))?$/.exec(field) ?? [];
  return { name: given ?? path, path, ...(form !== undefined && { form }) };
}

/** `name: value` for a field of `item`, or undefined when the item does not have it. */
export function fieldText(item: unknown, field: string): string | undefined {
  const { name, path, form } = fieldParts(field);
  const values = found(item, path).map((value) => FORMS[form ?? ""]?.(value) ?? value);
  if (values.length === 0) return undefined;
  return `${name}: ${oneLine(values.flat().map(drawn).join(", "))}`;
}

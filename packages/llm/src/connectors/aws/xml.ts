import { aaError, err, ok, type Result } from "@aa/core";
import type { ConnectorReply } from "#src/connectors/request.ts";

/**
 * AWS's older services answer in XML. This reads just what they send: elements and text. A
 * document type, and with it every entity but the five of XML itself, is refused, and depth is
 * bounded, so a reply cannot make this read anything else or grow.
 */

const MAX_DEPTH = 40;
const TOKEN = /<(\/?)([A-Za-z_][\w:.-]*)((?:[^<>"']|"[^"<]*"|'[^'<]*')*?)(\/?)>|([^<]+)/y;
const PROLOG = /^\uFEFF?\s*(?:<\?xml[^<>]*\?>)?\s*/;
/** What AWS calls the elements of a list; their parent is that list. */
const ITEM = new Set(["member", "item"]);
const ENTITIES: Readonly<Record<string, string>> = {
  amp: "&",
  lt: "<",
  gt: ">",
  quot: '"',
  apos: "'",
};

const plain = (text: string) =>
  text.replace(/&(?:#(\d{1,7})|#x([0-9a-f]{1,6})|(\w+));/gi, (all, dec, hex, name) => {
    if (name !== undefined) return Object.hasOwn(ENTITIES, name) ? (ENTITIES[name] ?? all) : all;
    const code = dec === undefined ? Number.parseInt(hex, 16) : Number(dec);
    return code <= 0x10ffff ? String.fromCodePoint(code) : all;
  });

interface Open {
  readonly name: string;
  readonly children: [name: string, value: unknown][];
  text: string;
}

/** An element's value: its text, the list of its items, or an object of its children. */
function elementValue({ children, text }: Open): unknown {
  if (children.length === 0) return plain(text).trim();
  if (children.every(([name]) => ITEM.has(name))) return children.map(([, value]) => value);
  const named = Map.groupBy(children, ([name]) => name);
  return Object.fromEntries(
    [...named].map(([name, all]) => [name, all.length === 1 ? all[0]?.[1] : all.map(([, v]) => v)]),
  );
}

/** The document as `{ root: value }`, or undefined when it is not what AWS sends. */
export function parseXml(xml: string): Record<string, unknown> | undefined {
  TOKEN.lastIndex = PROLOG.exec(xml)?.[0].length ?? 0;
  const top: Open = { name: "", children: [], text: "" };
  const stack = [top];
  while (TOKEN.lastIndex < xml.length) {
    const match = TOKEN.exec(xml);
    const at = stack.at(-1);
    if (match === null || at === undefined || stack.length > MAX_DEPTH) return undefined;
    const [, closing, name = "", , empty, text] = match;
    if (text !== undefined) at.text += text;
    else if (closing === "/") {
      const parent = stack.at(-2);
      if (at.name !== name || parent === undefined) return undefined;
      stack.pop();
      parent.children.push([name, elementValue(at)]);
    } else if (empty === "/") at.children.push([name, ""]);
    else stack.push({ name, children: [], text: "" });
  }
  const [root] = top.children;
  if (stack.length !== 1 || root === undefined || top.children.length !== 1) return undefined;
  return { [root[0]]: root[1] };
}

/** A reply's bytes as XML. */
export function xmlOf(provider: string, { bytes }: ConnectorReply): Result<unknown> {
  const read = parseXml(new TextDecoder().decode(bytes));
  return read === undefined
    ? err(aaError("INTERNAL_CONNECTOR_FAILED", `${provider}'s answer could not be read`))
    : ok(read);
}

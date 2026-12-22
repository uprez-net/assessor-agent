import type { ParsedSegment } from "@aa/core";

/**
 * mammoth's HTML as segments (#271): a heading as `#` to `######` and its text, so the chunker
 * follows the document's sections; a paragraph or list item as its text; a table a row at a time,
 * each row after the first with its header cells (`Severity: High | Response time: 1 hour`).
 * Positions count paragraphs from 1, a table cell's included, as the raw-text reading did. The
 * HTML is mammoth's own, from the document's XML: read by string rules, never rendered.
 */
const TAG_OR_TEXT = /<(\/?)([a-z][a-z0-9]*)\b[^>]*>|([^<]+)/gi;
const ENTITIES: Readonly<Record<string, string>> = {
  amp: "&",
  lt: "<",
  gt: ">",
  quot: '"',
  apos: "'",
  nbsp: " ",
};
const BLOCKS = new Set(["p", "h1", "h2", "h3", "h4", "h5", "h6", "li"]);

const decode = (text: string) =>
  text.replace(/&(?:#x([0-9a-f]+)|#(\d+)|([a-z]+));/gi, (whole, hex, decimal, name) => {
    if (name !== undefined) return ENTITIES[name.toLowerCase()] ?? whole;
    const code = Number.parseInt(hex ?? decimal, hex === undefined ? 10 : 16);
    return code <= 0x10ffff ? String.fromCodePoint(code) : whole;
  });

interface Cell {
  text: string;
  first: number;
  last: number;
}

/** One table row's segment: the header row as it is, any other with its header cells. */
function rowText(cells: readonly Cell[], header: readonly string[] | undefined): string {
  return cells
    .map((cell, i) => {
      const name = header?.[i] ?? "";
      return name === "" || cell.text === "" ? cell.text : `${name}: ${cell.text}`;
    })
    .join(" | ");
}

function tableSegments(rows: readonly Cell[][]): ParsedSegment[] {
  const header = rows[0]?.map((cell) => cell.text);
  return rows.flatMap((cells, i) => {
    if (cells.every((cell) => cell.text === "")) return [];
    const text = rowText(cells, i === 0 ? undefined : header);
    const lineStart = Math.min(...cells.map((cell) => cell.first));
    const lineEnd = Math.max(...cells.map((cell) => cell.last));
    return [{ text, lineStart, lineEnd }];
  });
}

export function docxHtmlSegments(html: string): ParsedSegment[] {
  const segments: ParsedSegment[] = [];
  const tables: Cell[][][] = [];
  let line = 0;
  let block: { tag: string; text: string } | undefined;
  let cell: Cell | undefined;
  for (const [, closing, rawTag, text] of html.matchAll(TAG_OR_TEXT)) {
    const tag = rawTag?.toLowerCase();
    if (text !== undefined) {
      if (block !== undefined) block.text += decode(text);
      continue;
    }
    if (tag === "br" && block !== undefined) block.text += " ";
    else if (tag !== undefined && BLOCKS.has(tag)) {
      if (closing === "") {
        line += 1;
        block = { tag, text: "" };
        continue;
      }
      const words = block?.text.replace(/[ \n]+/g, " ").trim() ?? "";
      const level = /^h([1-6])$/.exec(block?.tag ?? "")?.[1];
      block = undefined;
      if (cell !== undefined) {
        cell.text = [cell.text, words].filter((part) => part !== "").join(" ");
        cell.last = line;
      } else if (words !== "") {
        const shown = level === undefined ? words : `${"#".repeat(Number(level))} ${words}`;
        segments.push({ text: shown, lineStart: line, lineEnd: line });
      }
    } else if (tag === "table" && closing === "") tables.push([]);
    else if (tag === "tr" && closing === "") tables.at(-1)?.push([]);
    else if ((tag === "td" || tag === "th") && closing === "" && tables.length === 1) {
      cell = { text: "", first: line + 1, last: line + 1 };
      tables.at(-1)?.at(-1)?.push(cell);
    } else if ((tag === "td" || tag === "th") && closing === "/" && tables.length === 1) {
      cell = undefined;
    } else if (tag === "table" && closing === "/") {
      const rows = tables.pop() ?? [];
      // A table inside a cell is read as that cell's text, by the cell paragraphs above.
      if (tables.length === 0) segments.push(...tableSegments(rows));
    }
  }
  return segments;
}

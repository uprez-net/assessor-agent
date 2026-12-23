import type { ParsedSegment } from "@aa/core";

/**
 * mammoth's HTML as segments (#271): a heading as `#` to `######` and its text, so the chunker
 * follows the document's sections; a paragraph or list item as its text; a table a row at a time,
 * each row after the first with its header cells (`Severity: High | Response time: 1 hour`),
 * merged cells (`rowspan`, `colspan`) placed in the columns they cover. A list item that holds a
 * nested list keeps its own text, before the nested items. Positions count paragraphs from 1, a
 * table cell's included, as the raw-text reading did. The HTML is mammoth's own, from the
 * document's XML: read by string rules, never rendered.
 */
const TAG_OR_TEXT = /<(\/?)([a-z][a-z0-9]*)\b([^>]*)>|([^<]+)/gi;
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

/** Word allows 63 columns; a wider `colspan` in a hostile file is cut to this. */
const MAX_COLSPAN = 64;

interface Cell {
  text: string;
  first: number;
  last: number;
  readonly colspan: number;
  readonly rowspan: number;
}

const COLSPAN = /\bcolspan\s*=\s*"?(\d+)/i;
const ROWSPAN = /\browspan\s*=\s*"?(\d+)/i;

/**
 * A merge attribute of a cell's tag, at least 1 and at most `max`; 1 when absent. A row span is
 * not cut: mammoth counts every continuation row, and a column's cover is one counter, so a long
 * span costs nothing.
 */
const span = (attributes: string, attribute: RegExp, max = Number.POSITIVE_INFINITY) =>
  Math.min(Math.max(1, Number(attribute.exec(attributes)?.[1] ?? 1)), max);

/** The column each cell starts in, once the cells merged down from rows above are skipped. */
function columnsOf(rows: readonly Cell[][]): number[][] {
  const coveredFor: number[] = [];
  return rows.map((cells) => {
    let column = 0;
    const columns = cells.map((cell) => {
      while ((coveredFor[column] ?? 0) > 0) column += 1;
      const at = column;
      for (let k = 0; k < cell.colspan; k++) coveredFor[at + k] = cell.rowspan;
      column += cell.colspan;
      return at;
    });
    coveredFor.forEach((rows, i) => {
      coveredFor[i] = Math.max(0, rows - 1);
    });
    return columns;
  });
}

/** One table row's segment: the header row as it is, any other with its header cells. */
function rowText(
  cells: readonly Cell[],
  columns: readonly number[],
  header: readonly string[] | undefined,
): string {
  return cells
    .map((cell, i) => {
      const name = header?.[columns[i] ?? i] ?? "";
      return name === "" || cell.text === "" ? cell.text : `${name}: ${cell.text}`;
    })
    .join(" | ");
}

function tableSegments(rows: readonly Cell[][]): ParsedSegment[] {
  const columns = columnsOf(rows);
  const header: string[] = [];
  rows[0]?.forEach((cell, i) => {
    const at = columns[0]?.[i] ?? i;
    for (let k = 0; k < cell.colspan; k++) header[at + k] = cell.text;
  });
  return rows.flatMap((cells, i) => {
    if (cells.every((cell) => cell.text === "")) return [];
    const text = rowText(cells, columns[i] ?? [], i === 0 ? undefined : header);
    const lineStart = Math.min(...cells.map((cell) => cell.first));
    const lineEnd = Math.max(...cells.map((cell) => cell.last));
    return [{ text, lineStart, lineEnd }];
  });
}

interface Block {
  readonly tag: string;
  readonly line: number;
  text: string;
}

export function docxHtmlSegments(html: string): ParsedSegment[] {
  const segments: ParsedSegment[] = [];
  const tables: Cell[][][] = [];
  let line = 0;
  // Open blocks, innermost last: a list item can hold a nested list's items.
  const blocks: Block[] = [];
  let cell: Cell | undefined;
  /** A block's text so far, to the cell it is in or as its own segment; then the block is empty. */
  const flush = (block: Block) => {
    const words = block.text.replace(/[ \n]+/g, " ").trim();
    block.text = "";
    if (cell !== undefined) {
      cell.text = [cell.text, words].filter((part) => part !== "").join(" ");
      cell.last = Math.max(cell.last, block.line);
    } else if (words !== "") {
      const level = /^h([1-6])$/.exec(block.tag)?.[1];
      const shown = level === undefined ? words : `${"#".repeat(Number(level))} ${words}`;
      segments.push({ text: shown, lineStart: block.line, lineEnd: block.line });
    }
  };
  for (const [, closing, rawTag, attributes = "", text] of html.matchAll(TAG_OR_TEXT)) {
    const tag = rawTag?.toLowerCase();
    const open = blocks.at(-1);
    if (text !== undefined) {
      if (open !== undefined) open.text += decode(text);
      continue;
    }
    if (tag === "br" && open !== undefined) open.text += " ";
    else if (tag !== undefined && BLOCKS.has(tag)) {
      if (closing === "") {
        // The parent's text comes first, so a nested item never drops or repeats it.
        if (open !== undefined) flush(open);
        line += 1;
        blocks.push({ tag, line, text: "" });
        continue;
      }
      const closed = blocks.pop();
      if (closed !== undefined) flush(closed);
    } else if (tag === "table" && closing === "") tables.push([]);
    else if (tag === "tr" && closing === "") tables.at(-1)?.push([]);
    else if ((tag === "td" || tag === "th") && closing === "" && tables.length === 1) {
      const colspan = span(attributes, COLSPAN, MAX_COLSPAN);
      const rowspan = span(attributes, ROWSPAN);
      cell = { text: "", first: line + 1, last: line + 1, colspan, rowspan };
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

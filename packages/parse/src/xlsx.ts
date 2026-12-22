import {
  fromPromise,
  MAX_SEGMENT_LABEL_CHARS,
  ok,
  type ParsedSegment,
  type ParserPort,
} from "@aa/core";
import { toUnreadable } from "#src/errors.ts";
import { MEDIA } from "#src/media-types.ts";
import { cellText } from "#src/sheet/cell-text.ts";
import { rowSegment } from "#src/sheet/row-segment.ts";

/**
 * A strict read of every sheet that keeps at most one cell (`range`). It checks each part's
 * CRC, decodes UTF-8 strictly and refuses XML cut off inside a tag, none of which the row stream
 * does, so a damaged sheet still fails as it did before streaming. It also names the sheets.
 * Neither read checks that every element closes: a sheet cut off between two tags reads as the
 * rows before the cut.
 */
const STRICT_CHECK = { sparse: true, range: "A1:A1" } as const;

/**
 * Every sheet's name and text, streamed a row at a time, so memory follows the rows in flight and
 * not every cell of the workbook at once.
 */
async function workbookSegments(bytes: Uint8Array): Promise<ParsedSegment[]> {
  const { readXlsx, streamXlsxRows } = await import("hucre/xlsx");
  const { sheets } = await readXlsx(bytes, STRICT_CHECK);
  const segments: ParsedSegment[] = [];
  for (const [index, { name }] of sheets.entries()) {
    const page = index + 1;
    const first = segments.length;
    let header: string | undefined;
    let seen = 0;
    for await (const row of streamXlsxRows(bytes, { sheet: index })) {
      const segment = rowSegment(row.index, row.values.map(cellText));
      if (segment === undefined) continue;
      seen += 1;
      if (header === undefined && seen <= HEADER_ROWS && isHeaderRow(segment.text)) {
        header = segment.text;
      }
      segments.push({ ...segment, page });
    }
    const label = sheetLabel(name, header);
    if (name !== "") segments.splice(first, 0, { text: name, page, label });
    else if (segments[first] !== undefined) segments[first] = { ...segments[first], label };
  }
  return segments;
}

/** The rows with text a sheet's header row is looked for in: a title or note may come first. */
const HEADER_ROWS = 5;

/** The cells of a row with text. */
const cellsOf = (row: string) => row.split("\t").filter((cell) => cell !== "");

/** One cell is a note or a title, not a header row. */
const isHeaderRow = (row: string) => cellsOf(row).length >= 2;

/**
 * The context of every row of a sheet (#271, #272): its name and its header row (the first of
 * its first `HEADER_ROWS` rows with text that has two cells or more), so a chunk from row 300
 * still says which sheet and which columns it is.
 */
export function sheetLabel(name: string, header: string | undefined): string {
  const columns =
    header === undefined || !isHeaderRow(header) ? undefined : cellsOf(header).join(" | ");
  const text = [`Sheet ${name || "(unnamed)"}`, columns && `columns: ${columns}`]
    .filter(Boolean)
    .join(" · ");
  return text.length <= MAX_SEGMENT_LABEL_CHARS
    ? text
    : `${text.slice(0, MAX_SEGMENT_LABEL_CHARS - 1)}…`;
}

/**
 * XLSX through hucre: each worksheet is a page, numbered in tab order from 1. A sheet's name is
 * its first segment, labelled with the name and header row (`sheetLabel`), then each row with
 * text, in the order the file stores them, is one segment with its cell range. Formulas give their cached results and are never evaluated. hucre is
 * loaded on first use, so only the parse worker pays for it.
 */
export const xlsxParser: ParserPort = {
  mediaType: MEDIA.xlsx,
  async parse(bytes) {
    const read = await fromPromise(workbookSegments(bytes), toUnreadable);
    return read.ok ? ok({ mediaType: MEDIA.xlsx, segments: read.value }) : read;
  },
};

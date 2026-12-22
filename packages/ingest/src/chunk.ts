import type { Chunk, EntryPath, ParsedSegment } from "@aa/core";
import { boundingRange } from "#src/cells.ts";
import { contextHeader, type Place, placed } from "#src/chunk-context.ts";

/**
 * Chunking (BUILD-SPEC, Local index: about 400 tokens, split on headings, paragraphs and table
 * rows, 15% overlap, each chunk keeping its file, page, line range and cell range). Parsers
 * already return one segment per paragraph, heading or table row, so a chunk is a run of whole
 * segments from one page (or sheet) of one file, never mixing an email's own text with what it
 * quotes (#271); only a segment longer than a chunk is cut, at
 * token boundaries, with its lines counted so each piece keeps its own line range.
 */
export const CHUNK_TOKENS = 400;
/** 15% of a chunk, carried from the end of one chunk into the next. */
export const OVERLAP_TOKENS = 60;
/** A heading starts a new chunk once the current one holds at least this much. */
const HEADING_BREAK_TOKENS = 100;

/**
 * A chunk before it has ids: what `Chunk` holds besides `id` and `fileId`, and what is stored
 * beside it (`ChunkContext`): its context header and whether it is text an email quotes.
 */
export type ChunkDraft = Omit<Chunk, "id" | "fileId"> & {
  readonly context: string;
  readonly quoted?: true;
};

/**
 * A token as the chunker counts it: a run of letters, digits and underscores, or any other
 * single character that is not white space. Close to how embedding tokenisers split English
 * prose and identifiers, and the same on every machine. The search tokeniser (P3-T1) is
 * separate: this only sizes chunks.
 */
const TOKEN = /[\p{L}\p{N}_]+|[^\s\p{L}\p{N}_]/gu;

export const countTokens = (text: string): number => {
  let count = 0;
  for (const _ of text.matchAll(TOKEN)) count += 1;
  return count;
};

type Placed = ParsedSegment & { readonly place: Place };
type Piece = Placed & { readonly tokens: number };

/** Counts line breaks up to offsets that only move forward, so a long text is read once. */
function lineCounter(text: string) {
  let offset = 0;
  let lines = 0;
  return (to: number): number => {
    for (
      let at = text.indexOf("\n", offset);
      at !== -1 && at < to;
      at = text.indexOf("\n", at + 1)
    ) {
      lines += 1;
    }
    offset = Math.max(offset, to);
    return lines;
  };
}

/**
 * The pieces of one segment: itself, or windows of `CHUNK_TOKENS` tokens that start every
 * `CHUNK_TOKENS - OVERLAP_TOKENS` tokens, so neighbours share `OVERLAP_TOKENS`. Tokens are read
 * once, in order, keeping only the windows still open (at most two), so a long segment costs
 * no more than its pieces.
 */
function piecesOf(segment: Placed): Piece[] {
  const { confidence: _confidence, label: _label, ...fields } = segment;
  const { text, lineStart } = segment;
  const total = countTokens(text);
  if (total === 0) return [];
  if (total <= CHUNK_TOKENS) return [{ ...fields, tokens: total }];
  const linesBefore = lineCounter(text);
  const lineAt = (offset: number) =>
    lineStart === undefined ? undefined : lineStart + linesBefore(offset);
  const stride = CHUNK_TOKENS - OVERLAP_TOKENS;
  const pieces: Piece[] = [];
  const open: { first: number; start: number; line: number | undefined }[] = [];
  const close = (
    first: number,
    start: number,
    line: number | undefined,
    end: number,
    last: number,
  ) => {
    const lines = line === undefined ? {} : { lineStart: line, lineEnd: lineAt(end) };
    pieces.push({ ...fields, text: text.slice(start, end), ...lines, tokens: last - first + 1 });
  };
  let index = 0;
  let end = 0;
  for (const token of text.matchAll(TOKEN)) {
    if (index % stride === 0 && index + OVERLAP_TOKENS < total) {
      open.push({ first: index, start: token.index, line: lineAt(token.index) });
    }
    end = token.index + token[0].length;
    const window = open[0];
    if (window !== undefined && index - window.first === CHUNK_TOKENS - 1) {
      open.shift();
      close(window.first, window.start, window.line, end, index);
    }
    index += 1;
  }
  for (const window of open) close(window.first, window.start, window.line, end, index - 1);
  return pieces;
}

const isHeading = (piece: Piece) => /^#{1,6}\s/.test(piece.text);
const isRow = (piece: Piece) => piece.cellRange !== undefined;

/**
 * One chunk from a run of pieces of one page: their text, positions spanning them all, and the
 * context header of the first piece's place.
 */
function draftOf(
  pieces: readonly Piece[],
  entryPath: EntryPath | undefined,
  source: string | undefined,
): ChunkDraft {
  const text = pieces
    .map((piece, i) => {
      const before = pieces[i - 1];
      if (before === undefined) return piece.text;
      return `${isRow(before) && isRow(piece) ? "\n" : "\n\n"}${piece.text}`;
    })
    .join("");
  const starts = pieces.flatMap((piece) =>
    piece.lineStart === undefined ? [] : [piece.lineStart],
  );
  const ends = pieces.flatMap((piece) => (piece.lineEnd === undefined ? [] : [piece.lineEnd]));
  const cellRange = boundingRange(pieces.flatMap((piece) => piece.cellRange ?? []));
  const page = pieces[0]?.page;
  const quoted = pieces[0]?.quoted;
  return {
    ...(entryPath === undefined ? {} : { entryPath }),
    text,
    ...(page === undefined ? {} : { page }),
    ...(starts.length === 0 ? {} : { lineStart: Math.min(...starts) }),
    ...(ends.length === 0 ? {} : { lineEnd: Math.max(...ends) }),
    ...(cellRange === undefined ? {} : { cellRange }),
    ...(quoted === undefined ? {} : { quoted }),
    context: contextHeader(source, entryPath, pieces[0]?.place ?? {}),
    tokens: pieces.reduce((sum, piece) => sum + piece.tokens, 0),
  };
}

/** The trailing pieces of a full chunk that the next one starts with: at most the overlap. */
function overlapOf(pieces: readonly Piece[]): Piece[] {
  const carried: Piece[] = [];
  let tokens = 0;
  for (let i = pieces.length - 1; i > 0; i--) {
    const piece = pieces[i] as Piece;
    if (tokens + piece.tokens > OVERLAP_TOKENS) break;
    carried.unshift(piece);
    tokens += piece.tokens;
  }
  return carried;
}

/**
 * The chunks of one file's segments, in order. `entryPath` names the file inside an archive or
 * email they came from, for the chunks of an inner file; `source`, the evidence file's stored
 * path, for the context header. No chunk is longer than `CHUNK_TOKENS` or crosses a page, and
 * segments with no tokens give no chunk.
 */
export function chunkSegments(
  segments: readonly ParsedSegment[],
  entryPath?: EntryPath,
  source?: string,
): ChunkDraft[] {
  const drafts: ChunkDraft[] = [];
  let current: Piece[] = [];
  let tokens = 0;
  const flush = () => {
    if (current.length > 0) drafts.push(draftOf(current, entryPath, source));
  };
  for (const piece of placed(segments).flatMap(piecesOf)) {
    const first = current[0];
    // A page, or a switch between an email's own text and what it quotes, starts a new chunk.
    const newPage =
      first !== undefined && (first.page !== piece.page || first.quoted !== piece.quoted);
    const heading = isHeading(piece) && tokens >= HEADING_BREAK_TOKENS;
    const full = tokens + piece.tokens > CHUNK_TOKENS;
    if (first !== undefined && (newPage || heading || full)) {
      flush();
      const carried = newPage || heading ? [] : overlapOf(current);
      const carriedTokens = carried.reduce((sum, p) => sum + p.tokens, 0);
      current = carriedTokens + piece.tokens > CHUNK_TOKENS ? [] : carried;
      tokens = current === carried ? carriedTokens : 0;
    }
    current.push(piece);
    tokens += piece.tokens;
  }
  flush();
  return drafts;
}

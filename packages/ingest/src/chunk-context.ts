import { type EntryPath, MAX_CHUNK_CONTEXT_CHARS, type ParsedSegment } from "@aa/core";

/** Where a segment sits, as its parser and headings say: the label in force and the section. */
export interface Place {
  readonly label?: string | undefined;
  readonly section?: string | undefined;
}

const HEADING = /^(#{1,6})\s+(.+)/;

/**
 * Each segment with its place (#272): the last label a parser gave at or before it (labels are
 * sticky: a sheet's or an email's applies to every segment after it), and the path of `#`
 * headings above it, a heading's own text included.
 */
export function placed<S extends ParsedSegment>(segments: readonly S[]): (S & { place: Place })[] {
  let label: string | undefined;
  const headings: string[] = [];
  return segments.map((segment) => {
    if (segment.label !== undefined) label = segment.label;
    const heading = HEADING.exec(segment.text);
    if (heading !== null) {
      const level = (heading[1] as string).length;
      headings.length = Math.min(headings.length, level - 1);
      headings[level - 1] = (heading[2] as string).trim();
    }
    const section = headings.filter((text) => text !== undefined && text !== "").join(" > ");
    return { ...segment, place: { label, section: section === "" ? undefined : section } };
  });
}

/**
 * A chunk's one-line context header (#272), built by code from the file, never by a model: its
 * stored path and the path inside an archive or email, the parser's label (an email's subject,
 * sender, date and thread; a sheet's name and header row; a PDF's title) and the heading path.
 * Kept beside the chunk, never in its text: search and embeddings read it, quotes are never
 * checked against it.
 */
export function contextHeader(
  source: string | undefined,
  entryPath: EntryPath | undefined,
  place: Place,
): string {
  const file = [source, ...(entryPath ?? [])].filter((part) => part !== undefined).join(" > ");
  const parts = [
    file === "" ? undefined : `File: ${file}`,
    place.label,
    place.section === undefined ? undefined : `Section: ${place.section}`,
  ].filter((part): part is string => part !== undefined);
  const header = parts.join(" | ");
  return header.length <= MAX_CHUNK_CONTEXT_CHARS
    ? header
    : `${header.slice(0, MAX_CHUNK_CONTEXT_CHARS - 1)}…`;
}

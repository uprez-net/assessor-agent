import type { EvidenceLibraryItem, InjectionFlag } from "@aa/core";

/**
 * The Evidence library's pure parts (P14-T8): which items an ingest added, how a size reads, and
 * a chunk cut at its flags so each possible prompt injection is marked in place (FR-15).
 */

/** The ids in `after` that `before` did not have: what was stored in between. */
export function addedIds(
  before: readonly EvidenceLibraryItem[],
  after: readonly EvidenceLibraryItem[],
): Set<string> {
  const known = new Set(before.map((item) => item.id));
  return new Set(after.filter((item) => !known.has(item.id)).map((item) => item.id));
}

/** The stored media types in the words an assessor uses (#287). */
const TYPE_WORDS: Readonly<Record<string, string>> = {
  "text/plain": "Text",
  "text/csv": "CSV",
  "text/markdown": "Markdown",
  "application/pdf": "PDF",
  "application/vnd.openxmlformats-officedocument.wordprocessingml.document": "Word",
  "application/vnd.openxmlformats-officedocument.spreadsheetml.sheet": "Excel",
  "application/vnd.openxmlformats-officedocument.presentationml.presentation": "PowerPoint",
  "application/zip": "ZIP archive",
  "message/rfc822": "Email",
  "application/vnd.ms-outlook": "Outlook email",
  "image/png": "PNG image",
  "image/jpeg": "JPEG image",
  "image/gif": "GIF image",
  "image/tiff": "TIFF image",
  "application/octet-stream": "Unknown",
};

/** A file's type in words; a type with none keeps its media type. */
export const typeWords = (mediaType: string): string => TYPE_WORDS[mediaType] ?? mediaType;

/** Why a file gave no text, or undefined when it did. */
function parseReason(item: EvidenceLibraryItem): string | undefined {
  switch (item.parseStatus) {
    case "failed":
      return `Parse failed${item.parseFailure === undefined ? "" : `: ${item.parseFailure}`}`;
    case "needs_ocr":
      return "No text: it needs OCR";
    case "pending":
      return "Not parsed yet";
    default:
      return item.chunks === 0 ? "No text found" : undefined;
  }
}

/** Why a file needs a look, in words, or undefined when nothing is amiss. */
export function lookReason(item: EvidenceLibraryItem): string | undefined {
  const reasons = [parseReason(item), item.partial && "Partial: its import did not finish"];
  return reasons.filter(Boolean).join("; ") || undefined;
}

export interface Piece {
  readonly text: string;
  readonly flag?: InjectionFlag["cue"] | undefined;
}

/** A chunk's text in pieces, each flagged span its own piece; overlapping flags merge. */
export function flaggedPieces(text: string, flags: readonly InjectionFlag[]): Piece[] {
  const spans = flags
    .map((flag) => ({ ...flag.span, cue: flag.cue }))
    .filter((span) => span.start < text.length)
    .toSorted((a, b) => a.start - b.start);
  const pieces: Piece[] = [];
  let at = 0;
  for (const span of spans) {
    const start = Math.max(span.start, at);
    const end = Math.min(span.end, text.length);
    if (end <= start) continue;
    if (start > at) pieces.push({ text: text.slice(at, start) });
    pieces.push({ text: text.slice(start, end), flag: span.cue });
    at = end;
  }
  if (at < text.length) pieces.push({ text: text.slice(at) });
  return pieces;
}

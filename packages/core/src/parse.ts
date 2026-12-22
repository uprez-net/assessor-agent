import { z } from "zod";
import { PARSE_LIMITS } from "#src/parse-limits.ts";

/**
 * A media type without parameters, such as `text/plain`: lowercase, as the parse sandbox and the
 * parser registry key it. Free text cannot pass, so a media type is safe to log.
 */
export const MediaType = z
  .string()
  .regex(/^[a-z0-9][a-z0-9.+-]{0,62}\/[a-z0-9][a-z0-9.+-]{0,126}$/, "invalid media type");
export type MediaType = z.infer<typeof MediaType>;

const position = z.int().positive();

/** A spreadsheet cell or range in A1 notation, such as `B2` or `A1:C10`. */
const CellRange = z.string().regex(/^[A-Z]{1,3}[1-9]\d{0,6}(?::[A-Z]{1,3}[1-9]\d{0,6})?$/);

/** The text of a segment and where it came from; a stored `Chunk` has the same fields. */
export const SegmentFields = {
  text: z.string(),
  page: position.optional(),
  lineStart: position.optional(),
  lineEnd: position.optional(),
  cellRange: CellRange.optional(),
};

/** The longest `label` a parser may give a segment. */
export const MAX_SEGMENT_LABEL_CHARS = 300;

type SegmentLines = {
  readonly lineStart?: number | undefined;
  readonly lineEnd?: number | undefined;
};

/** A segment's line range runs forwards; `ParsedSegment` and `Chunk` both refine with it. */
export const LINES_IN_ORDER = [
  (s: SegmentLines) =>
    s.lineStart === undefined || s.lineEnd === undefined || s.lineEnd >= s.lineStart,
  "lineEnd must not come before lineStart",
] as const;

/**
 * One piece of text a parser extracted, with where it came from (BUILD-SPEC Appendix A, `Chunk`).
 * Lines and pages count from 1. `confidence` is given only for text read by OCR: the OCR
 * engine's mean confidence in the segment's words, from 0 to 100. `quoted` marks text an email
 * quotes or forwards from an earlier message (#271): chunked apart from the message's own text
 * and ranked below it. `label` is the context the
 * parser read for this and every later segment of the same file until the next label (#271):
 * an email's subject, sender, date and thread, a sheet's name and header row, a PDF's title.
 * Built by code from the file, never by a model; a chunk's context header starts from it
 * (#272). The text and the label are client evidence: they never reach a log or disk
 * unencrypted.
 */
export const ParsedSegment = z
  .strictObject({
    ...SegmentFields,
    confidence: z.number().min(0).max(100).optional(),
    quoted: z.literal(true).optional(),
    label: z.string().min(1).max(MAX_SEGMENT_LABEL_CHARS).optional(),
  })
  .refine(...LINES_IN_ORDER);
export type ParsedSegment = z.infer<typeof ParsedSegment>;

/**
 * Characters no name may hold: a backslash; any control character, C0, DEL and C1 (`Cc`); any
 * format character (`Cf`: bidi overrides and isolates such as U+202E and U+2066, zero-width
 * characters, the byte-order mark); a lone surrogate (`Cs`); private-use and unassigned code
 * points (`Co`, `Cn`), which no font can be trusted to show; the line and paragraph separators
 * U+2028 and U+2029 (`Zl`, `Zp`); and the blank letters and symbols that show as nothing: the
 * Hangul fillers U+115F, U+1160, U+3164 and U+FFA0, and the Braille blank U+2800. Each can make a
 * name show as something it is not (`invoice\u202Efdp.exe` shows as `invoiceexe.pdf`) or break
 * the line it is shown on.
 */
const UNSAFE_CHARACTER =
  /[\\\p{Cc}\p{Cf}\p{Cs}\p{Co}\p{Cn}\p{Zl}\p{Zp}\u115F\u1160\u3164\uFFA0\u2800]/u;

/** Every space separator but the ASCII space (`Zs`): no-break, en, em, thin, ideographic and so on. */
const OTHER_SPACE = /[\u00A0\u1680\u2000-\u200A\u202F\u205F\u3000]/u;

/**
 * Marks that draw nothing on their own and pass the name rules (issue #98): the combining grapheme
 * joiner U+034F, the Khmer inherent vowels U+17B4 and U+17B5, the Mongolian free variation
 * selectors U+180B to U+180D and U+180F, and the variation selectors U+FE00 to U+FE0F and
 * U+E0100 to U+E01EF. In a name they can only hide that two names differ.
 */
// biome-ignore lint/suspicious/noMisleadingCharacterClass: each mark is matched alone, on purpose
const INVISIBLE_MARK = /[\u034F\u17B4\u17B5\u180B-\u180D\u180F\uFE00-\uFE0F\u{E0100}-\u{E01EF}]/u;

/**
 * What `quotedName` writes as an escape: unsafe characters, quote marks, hidden spaces (any space
 * but U+0020, a run of spaces, a space at either end), marks that draw nothing (`INVISIBLE_MARK`)
 * and every combining mark (nonspacing, spacing or enclosing) after the third in a row, which
 * would otherwise pile up over the line.
 */
const SHOWN_ESCAPED = new RegExp(
  [
    UNSAFE_CHARACTER.source,
    OTHER_SPACE.source,
    INVISIBLE_MARK.source,
    '"|^ | $| (?= )|(?<= ) |(?<=\\p{M}{3})\\p{M}',
  ].join("|"),
  "gu",
);

/**
 * A file name or path as shown to a person (a terminal line, a report): in double quotes, with
 * each unsafe character (see `EntryName`), quote mark, hidden space and stacked combining mark
 * written as `\u{…}`, so that it shows as what it is and cannot break or reorder the line.
 */
export const quotedName = (name: string): string =>
  `"${name.replace(SHOWN_ESCAPED, (c) => `\\u{${(c.codePointAt(0) ?? 0).toString(16)}}`)}"`;

/**
 * A name part made only of dots and spaces: empty, `.` and `..`, and the forms Windows trims to
 * them (`.. `, `. .`), which would climb out of a folder if a name were ever used as a path there.
 */
const DOTS_AND_SPACES = /^[\p{Zs}.]*$/u;

/** True if `name` is a safe relative path: no traversal, root, drive or unsafe character. */
function isSafeRelativePath(name: string): boolean {
  if (UNSAFE_CHARACTER.test(name) || /^[A-Za-z]:/.test(name)) return false;
  return name.split("/").every((part) => !DOTS_AND_SPACES.test(part));
}

/**
 * The name of a file inside an archive or email, as the archive gives it: a relative path with
 * `/` between folders. Names that could climb out of a folder, start at a root or drive, use a
 * backslash, or hold a control, format, private-use, unassigned, line-separator or blank character
 * (NUL, C1 controls, bidi overrides and isolates, zero-width characters, U+2028 and U+2029,
 * Hangul fillers, the Braille blank) are refused, also after NFKC normalisation, which folds
 * look-alikes such as a fullwidth full stop into their ASCII form.
 *
 * Spaces are not refused, wherever they stand and however many: a double space is a common typo
 * in honest names (`Security  Policy.docx`, `folder /a.txt`), and a name never decides what a
 * file is (its bytes do). A long run of spaces can still push a real extension out of view
 * (`invoice.pdf`, sixty spaces, `.exe`), so whatever shows a name to a person must make its
 * spacing visible, for example by quoting it and escaping runs of spaces and spaces at its ends.
 */
export const EntryName = z
  .string()
  .min(1)
  .max(1024)
  .refine(
    (name) => isSafeRelativePath(name) && isSafeRelativePath(name.normalize("NFKC")),
    "unsafe entry name",
  );
export type EntryName = z.infer<typeof EntryName>;

/**
 * The name a file inside an archive or email is recorded under when its own name is withheld
 * (unsafe, or undecodable): `entry-N`, its place in its container. A real file named like this
 * is withheld too (`isEntryPlaceholder`), so a path part of this form is always a placeholder,
 * never a real name, and the two can never be confused (issue #98).
 */
export const entryPlaceholder = (ordinal: number): string => `entry-${ordinal}`;

/** True if a path part is an `entryPlaceholder`. */
export const isEntryPlaceholder = (part: string): boolean => /^entry-[1-9][0-9]*$/.test(part);

/**
 * One part of an entry path as shown to a person: a real name quoted and escaped (`quotedName`),
 * a placeholder unquoted and in words, so the two cannot look alike.
 */
export const shownEntryPart = (part: string): string =>
  isEntryPlaceholder(part) ? `[name withheld: ${part}]` : quotedName(part);

/**
 * What became of one file inside an archive or email: `parsed`; `unsupported` (no parser for
 * its type, an encrypted or unknown compression method, a link); `needs_ocr` (an image, not
 * read because this build has no OCR pack); `failed` (its parser could not read it); `refused`
 * (the container holds it where its own index does not list it, such as a zip local record its
 * central directory leaves out, so it was not read).
 */
export const EntryStatus = z.enum(["parsed", "unsupported", "needs_ocr", "failed", "refused"]);
export type EntryStatus = z.infer<typeof EntryStatus>;

/** Where a file inside the parsed file is: its name in each container, from the outside in. */
export const EntryPath = z.array(EntryName).min(1).max(PARSE_LIMITS.maxNestingDepth);
export type EntryPath = z.infer<typeof EntryPath>;

/** What is known of a file inside the parsed file besides its text (see `ParsedEntry`). */
const ENTRY_FIELDS = {
  path: EntryPath,
  status: EntryStatus,
  nameWithheld: z.literal(true).optional(),
  mediaType: MediaType,
  declaredMediaType: MediaType.optional(),
  sizeBytes: z.int().nonnegative().max(PARSE_LIMITS.maxFileBytes).optional(),
};

type EntryReadFields = {
  readonly status: EntryStatus;
  readonly sizeBytes?: number | undefined;
  readonly segments?: readonly unknown[];
};

/** A refused entry was never read: it has no size and no text. */
const REFUSED_UNREAD = [
  (e: EntryReadFields) =>
    e.status !== "refused" || (e.sizeBytes === undefined && (e.segments ?? []).length === 0),
  "a refused entry is never read, so it has no size or text",
] as const;

/**
 * One file found inside the parsed file, at any nesting level. `path` holds its name in each
 * container from the outside in, so `["a.zip", "b/c.txt"]` is `b/c.txt` inside `a.zip` inside
 * the parsed file. `nameWithheld` marks a file whose name broke the `EntryName` rules or could not
 * be decoded: its path ends with the placeholder `entry-N` (its place in its container) instead,
 * and it is read like any other. `mediaType` is what its bytes are; `declaredMediaType` is what
 * its name or email part claimed, given only when the two differ. `sizeBytes` is given for files
 * that were read, never for refused or unread ones.
 */
export const ParsedEntry = z
  .strictObject({ ...ENTRY_FIELDS, segments: z.array(ParsedSegment) })
  .refine(...REFUSED_UNREAD);
export type ParsedEntry = z.infer<typeof ParsedEntry>;

/**
 * A file inside an evidence file as the store keeps it in the evidence file's inventory: a
 * `ParsedEntry` without its text, which is kept in the evidence file's chunks instead.
 */
export const EvidenceEntry = z.strictObject(ENTRY_FIELDS).refine(...REFUSED_UNREAD);
export type EvidenceEntry = z.infer<typeof EvidenceEntry>;

/**
 * What a parser returns for one file: the media type its bytes are (sniffed, never taken from
 * the name), the text it found, and, for archives and emails, every file inside. The caller's
 * claimed type comes back as `declaredMediaType` only when it differs from what the bytes are.
 * A file of a type no parser reads (unknown binary) comes back with its type and no segments; an
 * image that was not read because this build has no OCR pack also has `status: "needs_ocr"`.
 */
export const ParseOutput = z.strictObject({
  mediaType: MediaType,
  declaredMediaType: MediaType.optional(),
  status: EntryStatus.extract(["needs_ocr"]).optional(),
  segments: z.array(ParsedSegment),
  entries: z.array(ParsedEntry).max(PARSE_LIMITS.maxEntries).optional(),
});
export type ParseOutput = z.infer<typeof ParseOutput>;

/**
 * Why a sandboxed parse gave no text, as a closed code (`@aa/sandbox` maps each to a fixed
 * error): the worker's own answers (`bad_request` … `limit_exceeded`), then what the parent saw.
 */
export const ParseFailure = z.enum([
  "bad_request",
  "unsupported_media_type",
  "parse_failed",
  "limit_exceeded",
  "input_too_large",
  "timeout",
  "memory_limit",
  "watchdog_unavailable",
  "containment_unavailable",
  "output_limit",
  "crashed",
  "malformed_output",
  "spawn_failed",
  "cancelled",
  "unexpected",
]);
export type ParseFailure = z.infer<typeof ParseFailure>;

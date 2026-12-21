import { MediaType } from "@aa/core";

/** The media types the parse package detects, parsed or not. */
export const MEDIA = {
  text: "text/plain",
  csv: "text/csv",
  markdown: "text/markdown",
  pdf: "application/pdf",
  docx: "application/vnd.openxmlformats-officedocument.wordprocessingml.document",
  xlsx: "application/vnd.openxmlformats-officedocument.spreadsheetml.sheet",
  pptx: "application/vnd.openxmlformats-officedocument.presentationml.presentation",
  zip: "application/zip",
  eml: "message/rfc822",
  msg: "application/vnd.ms-outlook",
  cfb: "application/x-cfb",
  png: "image/png",
  jpeg: "image/jpeg",
  gif: "image/gif",
  tiff: "image/tiff",
  unknown: "application/octet-stream",
} as const satisfies Record<string, MediaType>;

/**
 * The zip-based document types, each with the part that marks it beside `[Content_Types].xml`;
 * the folder that part is in holds the type's own parts. Sniffing (`sniff.ts`), the zip check
 * before a leaf (`ZIP_FAMILY`) and the part filter (`ooxml-parts.ts`) all read this one table, so
 * a zip-based type the sniffer learns gets the other two with it.
 */
export const ZIP_DOCUMENTS: readonly { readonly mediaType: MediaType; readonly marker: string }[] =
  [
    { mediaType: MEDIA.docx, marker: "word/document.xml" },
    { mediaType: MEDIA.xlsx, marker: "xl/workbook.xml" },
    { mediaType: MEDIA.pptx, marker: "ppt/presentation.xml" },
  ];

/**
 * Types whose files are zips read by a leaf parser (JSZip under mammoth and hucre), not by the
 * zip walker. Before a leaf of one of these runs, the file passes the walker's zip checks
 * (`verifyZipContainer`); so does any other leaf input that starts with a zip signature.
 */
export const ZIP_FAMILY: ReadonlySet<MediaType> = new Set(ZIP_DOCUMENTS.map((d) => d.mediaType));

/**
 * Images the OCR pack reads (`ocr/image-parser.ts`). Without the pack, a file of one of these
 * types is recorded as `needs_ocr` rather than `unsupported`. Not GIF: the OCR leaf checks an
 * image's declared size before decoding it, and a GIF's frames can each declare their own.
 */
export const OCR_MEDIA_TYPES: ReadonlySet<MediaType> = new Set([MEDIA.png, MEDIA.jpeg, MEDIA.tiff]);

const BY_EXTENSION: ReadonlyMap<string, MediaType> = new Map([
  ["txt", MEDIA.text],
  ["log", MEDIA.text],
  ["csv", MEDIA.csv],
  ["md", MEDIA.markdown],
  ["markdown", MEDIA.markdown],
  ["pdf", MEDIA.pdf],
  ["docx", MEDIA.docx],
  ["xlsx", MEDIA.xlsx],
  ["pptx", MEDIA.pptx],
  ["zip", MEDIA.zip],
  ["eml", MEDIA.eml],
  ["msg", MEDIA.msg],
  ["png", MEDIA.png],
  ["jpg", MEDIA.jpeg],
  ["jpeg", MEDIA.jpeg],
  ["gif", MEDIA.gif],
  ["tif", MEDIA.tiff],
  ["tiff", MEDIA.tiff],
]);

/** Every extension a name may claim a media type by, for the desktop picker's filter (#257). */
export const KNOWN_EXTENSIONS: readonly string[] = [...BY_EXTENSION.keys()];

/**
 * The media type a file name claims by its extension, or undefined. Only ever a claim: what a
 * file is comes from its bytes (sniff.ts); the claim is kept to record a mismatch.
 */
export function mediaTypeForName(name: string): MediaType | undefined {
  const extension = /\.([A-Za-z0-9]+)$/.exec(name)?.[1];
  return extension === undefined ? undefined : BY_EXTENSION.get(extension.toLowerCase());
}

/**
 * What an email attachment claims to be: its file name's extension first, then its part's
 * Content-Type when that is a plain media type. Like any claim, only recorded, never trusted.
 */
export function claimedMediaType(
  name: string | null | undefined,
  contentType: string | undefined,
): MediaType | undefined {
  const byName = name ? mediaTypeForName(name) : undefined;
  if (byName !== undefined) return byName;
  return MediaType.safeParse(contentType).success ? contentType : undefined;
}

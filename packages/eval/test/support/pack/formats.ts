/**
 * Writers for every file format in the evaluation pack. Each file is described once, as a label
 * (what the evidence register should say about it), its text and a builder for its bytes; the
 * builders are deterministic so the committed pack can be checked against them.
 */
import type { FileLabel } from "@aa/core";
import { buildZip, drawText, encodePng, encodeTiff, simplePdf } from "@aa/parse/testing";
import { writeXlsx } from "hucre";
import { BANNER, DOMAIN, ORG, type Person } from "./org.ts";

export interface PackFile {
  readonly label: FileLabel;
  /** The text the file holds (for an image, the text drawn in it), for quotes and checks. */
  readonly text: string;
  readonly build: () => Uint8Array | Promise<Uint8Array>;
}

export type Meta = Omit<FileLabel, "draft"> & { readonly draft?: boolean };

const encoder = new TextEncoder();
const encode = (text: string) => encoder.encode(text);
export const labelOf = (meta: Meta): FileLabel => ({ ...meta, draft: meta.draft ?? false });

/** A plain text or Markdown file. */
export function textFile(meta: Meta, lines: readonly string[]): PackFile {
  const text = `${lines.join("\n")}\n`;
  return { label: labelOf(meta), text, build: () => encode(text) };
}

/** One numbered section of a governance document. */
export interface Section {
  readonly number: string;
  readonly heading: string;
  readonly body: readonly string[];
}

/** A governance document: a policy, plan, standard or procedure. */
export interface DocSpec extends Meta {
  readonly owner: Person;
  readonly sections: readonly Section[];
}

/** The facts on a governance document's front page, one line each (FR-40 metadata). */
function frontMatter(doc: DocSpec): string[] {
  return [
    ...(doc.documentId === undefined ? [] : [`Document ID: ${doc.documentId}`]),
    ...(doc.version === undefined ? [] : [`Version: ${doc.version}`]),
    `Status: ${doc.draft === true ? "DRAFT - not approved" : "Approved"}`,
    ...(doc.approved === undefined ? [] : [`Approved: ${doc.approved}`]),
    ...(doc.reviewDue === undefined ? [] : [`Next review due: ${doc.reviewDue}`]),
    `Owner: ${doc.owner.name}, ${doc.owner.role}`,
  ];
}

const headingOf = (section: Section) => `${section.number} ${section.heading}`;

/** Paragraphs of a document: front matter, then each section's heading and body. */
function paragraphs(doc: DocSpec): string[] {
  return [
    BANNER,
    ORG,
    doc.title,
    ...frontMatter(doc),
    ...doc.sections.flatMap((s) => [headingOf(s), ...s.body]),
  ];
}

const XML_ESCAPES: Readonly<Record<string, string>> = { "&": "&amp;", "<": "&lt;", ">": "&gt;" };
export const xmlText = (text: string) => text.replace(/[&<>]/g, (c) => XML_ESCAPES[c] ?? c);

export const CONTENT_TYPES = `<?xml version="1.0" encoding="UTF-8" standalone="yes"?>
<Types xmlns="http://schemas.openxmlformats.org/package/2006/content-types"><Default Extension="rels" ContentType="application/vnd.openxmlformats-package.relationships+xml"/><Default Extension="xml" ContentType="application/xml"/><Override PartName="/word/document.xml" ContentType="application/vnd.openxmlformats-officedocument.wordprocessingml.document.main+xml"/></Types>`;
export const ROOT_RELS = `<?xml version="1.0" encoding="UTF-8" standalone="yes"?>
<Relationships xmlns="http://schemas.openxmlformats.org/package/2006/relationships"><Relationship Id="rId1" Type="http://schemas.openxmlformats.org/officeDocument/2006/relationships/officeDocument" Target="word/document.xml"/></Relationships>`;

/** A minimal DOCX: one paragraph per entry. */
function docxBytes(lines: readonly string[]): Uint8Array {
  const body = lines
    .map((line) => `<w:p><w:r><w:t xml:space="preserve">${xmlText(line)}</w:t></w:r></w:p>`)
    .join("");
  const document = `<?xml version="1.0" encoding="UTF-8" standalone="yes"?>
<w:document xmlns:w="http://schemas.openxmlformats.org/wordprocessingml/2006/main"><w:body>${body}</w:body></w:document>`;
  return buildZip([
    { name: "[Content_Types].xml", data: CONTENT_TYPES },
    { name: "_rels/.rels", data: ROOT_RELS },
    { name: "word/document.xml", data: document },
  ]);
}

/** Words of `text` packed into lines of at most `width` characters, for PDF pages. */
function wrap(text: string, width = 90): string[] {
  const lines: string[] = [];
  let line = "";
  for (const word of text.split(" ")) {
    if (line !== "" && line.length + 1 + word.length > width) {
      lines.push(line);
      line = word;
    } else {
      line = line === "" ? word : `${line} ${word}`;
    }
  }
  return [...lines, line];
}

const PDF_PAGE_LINES = 40;

function pdfBytes(lines: readonly string[]): Uint8Array {
  const wrapped = lines.flatMap((line) => (line === "" ? [""] : wrap(line)));
  const pages: string[][] = [];
  for (let at = 0; at < wrapped.length; at += PDF_PAGE_LINES) {
    pages.push(wrapped.slice(at, at + PDF_PAGE_LINES));
  }
  return simplePdf(pages);
}

/** A governance document in the format its path's extension names. */
export function documentFile(doc: DocSpec): PackFile {
  const { owner: _owner, sections: _sections, ...meta } = doc;
  const label = labelOf(meta);
  const lines = paragraphs(doc);
  const text = `${lines.join("\n")}\n`;
  if (doc.path.endsWith(".docx")) return { label, text, build: () => docxBytes(lines) };
  if (doc.path.endsWith(".pdf")) return { label, text, build: () => pdfBytes(lines) };
  if (doc.path.endsWith(".md")) {
    const markdown = [
      BANNER,
      "",
      `# ${ORG} - ${doc.title}`,
      "",
      ...frontMatter(doc),
      ...doc.sections.flatMap((s) => [
        "",
        `## ${headingOf(s)}`,
        ...s.body.flatMap((paragraph) => ["", paragraph]),
      ]),
    ];
    return textFile(meta, markdown);
  }
  return textFile(meta, lines);
}

export type Cell = string | number | null;

const csvCell = (cell: Cell) => {
  const text = cell === null ? "" : String(cell);
  return /[",\n]/.test(text) ? `"${text.replace(/"/g, '""')}"` : text;
};

const tableText = (rows: readonly (readonly Cell[])[]) =>
  `${rows.map((row) => row.map((cell) => (cell === null ? "" : String(cell))).join("\t")).join("\n")}\n`;

/** A CSV export, with the synthetic-data banner as its first row. */
export function csvFile(meta: Meta, exported: readonly (readonly Cell[])[]): PackFile {
  const rows = [[BANNER], ...exported];
  const csv = `${rows.map((row) => row.map(csvCell).join(",")).join("\n")}\n`;
  return { label: labelOf(meta), text: tableText(rows), build: () => encode(csv) };
}

export interface Sheet {
  readonly name: string;
  readonly rows: readonly (readonly Cell[])[];
}

/** Fixed workbook times keep the XLSX bytes the same on every build. */
const WORKBOOK_TIME = new Date(Date.UTC(2026, 10, 1));

/** A workbook, one sheet per entry, each with the synthetic-data banner as its first row. */
export function xlsxFile(meta: Meta, exported: readonly Sheet[]): PackFile {
  const sheets = exported.map((sheet) => ({ ...sheet, rows: [[BANNER], ...sheet.rows] }));
  const text = sheets.map((sheet) => `${sheet.name}\n${tableText(sheet.rows)}`).join("");
  const workbook = {
    properties: { created: WORKBOOK_TIME, modified: WORKBOOK_TIME },
    sheets: sheets.map((sheet) => ({ name: sheet.name, rows: sheet.rows.map((row) => [...row]) })),
  };
  return { label: labelOf(meta), text, build: () => writeXlsx(workbook) };
}

/** The banner drawn at the top of every image, in the pixel font's capitals. */
export const SCAN_BANNER = "SYNTHETIC - FICTIONAL ORGANISATION";

/** A screenshot or scanned page: the lines drawn in the pixel font, as PNG or TIFF. */
export function scanFile(meta: Meta, drawn: readonly string[]): PackFile {
  const lines = [SCAN_BANNER, ...drawn];
  const text = `${lines.join("\n")}\n`;
  const encodeImage = meta.path.endsWith(".tif") ? encodeTiff : encodePng;
  return { label: labelOf(meta), text, build: () => encodeImage(drawText(lines)) };
}

export interface Mail {
  readonly from: string;
  readonly to: string;
  readonly subject: string;
  /** Local time in Australian Eastern Daylight Time, `YYYY-MM-DDTHH:MM`. */
  readonly sent: string;
  readonly body: readonly string[];
  readonly attachment?: { readonly name: string; readonly text: string };
}

/**
 * An RFC 5322 date at Sydney's offset on that day: +1000 in winter, +1100 in daylight saving
 * (a May email said +1100 before #125).
 */
export function mailDate(local: string): string {
  const time = Temporal.PlainDateTime.from(local).toZonedDateTime("Australia/Sydney");
  const day = ["Mon", "Tue", "Wed", "Thu", "Fri", "Sat", "Sun"][time.dayOfWeek - 1];
  const month = [
    "Jan",
    "Feb",
    "Mar",
    "Apr",
    "May",
    "Jun",
    "Jul",
    "Aug",
    "Sep",
    "Oct",
    "Nov",
    "Dec",
  ];
  const hhmm = `${String(time.hour).padStart(2, "0")}:${String(time.minute).padStart(2, "0")}`;
  const offset = time.offset.replace(":", "");
  return `${day}, ${String(time.day).padStart(2, "0")} ${month[time.month - 1]} ${time.year} ${hhmm}:00 ${offset}`;
}

/**
 * A plain-text email, with one text attachment if given, as an `.eml` file. The attachment opens
 * with the synthetic-data banner too, so it is marked once decoded on its own (#125).
 */
export function mailFile(meta: Meta, mail: Mail, id: string): PackFile {
  const headers = [
    `From: ${mail.from}`,
    `To: ${mail.to}`,
    `Subject: ${mail.subject}`,
    `Date: ${mailDate(mail.sent)}`,
    `Message-ID: <${id}@${DOMAIN}>`,
    "MIME-Version: 1.0",
  ];
  const body = [BANNER, "", ...mail.body];
  const attachment = mail.attachment && {
    ...mail.attachment,
    text: `${BANNER}\n${mail.attachment.text}`,
  };
  const text = [...headers, "", ...body, ...(attachment ? [attachment.text] : [])].join("\n");
  const message =
    attachment === undefined
      ? [...headers, "Content-Type: text/plain; charset=us-ascii", "", ...body, ""]
      : [
          ...headers,
          `Content-Type: multipart/mixed; boundary="${id}"`,
          "",
          `--${id}`,
          "Content-Type: text/plain; charset=us-ascii",
          "",
          ...body,
          `--${id}`,
          `Content-Type: text/plain; charset=us-ascii; name="${attachment.name}"`,
          `Content-Disposition: attachment; filename="${attachment.name}"`,
          "Content-Transfer-Encoding: base64",
          "",
          Buffer.from(attachment.text).toString("base64"),
          `--${id}--`,
          "",
        ];
  return { label: labelOf(meta), text: `${text}\n`, build: () => encode(message.join("\r\n")) };
}

/** A zip of other pack files, each under the name given. */
export function zipFile(meta: Meta, entries: readonly [string, PackFile][]): PackFile {
  return {
    label: labelOf(meta),
    text: entries.map(([, file]) => file.text).join(""),
    build: async () =>
      buildZip(
        await Promise.all(
          entries.map(async ([name, file]) => ({ name, data: await file.build() })),
        ),
      ),
  };
}

/** A byte-for-byte copy of `file` under another path, as a client's second upload would be. */
export const copyOf = (file: PackFile, path: string): PackFile => ({
  ...file,
  label: { ...file.label, path },
});

/** One numbered section, for the document specs. */
export const section = (number: string, heading: string, ...body: string[]): Section => ({
  number,
  heading,
  body,
});

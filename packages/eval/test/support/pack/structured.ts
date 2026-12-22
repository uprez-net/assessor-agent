/**
 * Files whose structure carries the evidence (#271, #274): a DOCX with real heading styles and a
 * table, a PDF whose only page is a scanned image, and a workbook with a header row over 240
 * rows. Together they exercise the DOCX headings and table rows, page OCR, and the sheet and
 * column context the parsers and chunker give since v0.5.0.
 */
import { buildZip, drawText, imagePdf } from "@aa/parse/testing";
import {
  type Cell,
  CONTENT_TYPES,
  labelOf,
  type PackFile,
  ROOT_RELS,
  SCAN_BANNER,
  xlsxFile,
  xmlText,
} from "./formats.ts";
import { BANNER, ORG, PEOPLE, pad } from "./org.ts";

const W = 'xmlns:w="http://schemas.openxmlformats.org/wordprocessingml/2006/main"';
const STYLES = `<?xml version="1.0" encoding="UTF-8" standalone="yes"?>
<w:styles ${W}><w:style w:type="paragraph" w:styleId="Heading1"><w:name w:val="heading 1"/></w:style><w:style w:type="paragraph" w:styleId="Heading2"><w:name w:val="heading 2"/></w:style></w:styles>`;
const DOCUMENT_RELS = `<?xml version="1.0" encoding="UTF-8" standalone="yes"?>
<Relationships xmlns="http://schemas.openxmlformats.org/package/2006/relationships"><Relationship Id="rId1" Type="http://schemas.openxmlformats.org/officeDocument/2006/relationships/styles" Target="styles.xml"/></Relationships>`;
const STYLED_TYPES = CONTENT_TYPES.replace(
  "</Types>",
  '<Override PartName="/word/styles.xml" ContentType="application/vnd.openxmlformats-officedocument.wordprocessingml.styles+xml"/></Types>',
);

type Block =
  | { readonly heading: 1 | 2; readonly text: string }
  | { readonly text: string }
  | { readonly table: readonly (readonly string[])[] };

const run = (text: string) => `<w:r><w:t xml:space="preserve">${xmlText(text)}</w:t></w:r>`;
const paragraph = (text: string, style?: string) =>
  `<w:p>${style === undefined ? "" : `<w:pPr><w:pStyle w:val="${style}"/></w:pPr>`}${run(text)}</w:p>`;
const table = (rows: readonly (readonly string[])[]) =>
  `<w:tbl>${rows.map((row) => `<w:tr>${row.map((cell) => `<w:tc>${paragraph(cell)}</w:tc>`).join("")}</w:tr>`).join("")}</w:tbl>`;

function styledDocx(blocks: readonly Block[]): Uint8Array {
  const body = blocks
    .map((block) =>
      "table" in block
        ? table(block.table)
        : paragraph(block.text, "heading" in block ? `Heading${block.heading}` : undefined),
    )
    .join("");
  return buildZip([
    { name: "[Content_Types].xml", data: STYLED_TYPES },
    { name: "_rels/.rels", data: ROOT_RELS },
    { name: "word/_rels/document.xml.rels", data: DOCUMENT_RELS },
    { name: "word/styles.xml", data: STYLES },
    {
      name: "word/document.xml",
      data: `<?xml version="1.0" encoding="UTF-8" standalone="yes"?>\n<w:document ${W}><w:body>${body}</w:body></w:document>`,
    },
  ]);
}

export const EXCEPTION_APPROVALS: readonly (readonly string[])[] = [
  ["Exception type", "Approver", "Maximum duration"],
  ["Critical patch deferral", "Chief Information Security Officer", "14 days"],
  ["Non-critical patch deferral", "System Owner", "30 days"],
  ["Unsupported software", "Security committee", "90 days"],
];
export const EXCEPTION_REVIEW = "Open exceptions are reviewed at each security committee meeting.";

const exceptionBlocks: readonly Block[] = [
  { text: BANNER },
  { text: ORG },
  { heading: 1, text: "Patch Exception Procedure" },
  { text: "Document ID: PRO-022" },
  { text: "Version: 1.0" },
  { text: "Status: Approved" },
  { text: "Approved: 2026-06-15" },
  { text: "Next review due: 2027-06-15" },
  { text: `Owner: ${PEOPLE.ciso.name}, ${PEOPLE.ciso.role}` },
  { heading: 2, text: "1 Purpose" },
  {
    text: "How a patch that cannot be applied within the policy timeframe is deferred, and by whom.",
  },
  { heading: 2, text: "2 Exception approvals" },
  { table: EXCEPTION_APPROVALS },
  { heading: 2, text: "3 Review" },
  { text: EXCEPTION_REVIEW },
];

const exceptionProcedure: PackFile = {
  label: labelOf({
    path: "procedures/patch-exception.docx",
    kind: "procedure",
    title: "Patch Exception Procedure",
    documentId: "PRO-022",
    version: "1.0",
    approved: "2026-06-15",
    reviewDue: "2027-06-15",
  }),
  text: `${exceptionBlocks.flatMap((b) => ("table" in b ? b.table.map((r) => r.join("\t")) : [b.text])).join("\n")}\n`,
  build: () => styledDocx(exceptionBlocks),
};

/** A bitmap as one ASCII byte per pixel, ink dark and paper light, so the PDF stays text. */
const greyOf = (lines: readonly string[]) => {
  const bitmap = drawText(lines);
  return {
    ...bitmap,
    grey: bitmap.ink.map((row) => row.map((ink) => (ink ? " " : "~")).join("")).join(""),
  };
};

const VISITOR_LINES = [
  SCAN_BANNER,
  "SERVER ROOM ACCESS LOG NOVEMBER 2026",
  "04 NOV  D MOREAU-PATEL  ROUTER SWAP",
  "11 NOV  C LINDQVIST  DISK REPLACEMENT",
  "18 NOV  CASE VENDOR ENGINEER ESCORTED",
];

const scannedAccessLog: PackFile = {
  label: labelOf({
    path: "scans/server-room-access-log-2026-11.pdf",
    kind: "scan",
    title: "Server room access log, November 2026 (scanned)",
  }),
  text: `${VISITOR_LINES.join("\n")}\n`,
  build: () => {
    const { width, height, grey } = greyOf(VISITOR_LINES);
    return imagePdf(width, height, grey);
  },
};

/** Endpoints with disk encryption off in the November inventory; every other one is on. */
export const UNENCRYPTED_ENDPOINTS = ["ws-0137", "ws-0201"] as const;
const ENDPOINT_HEADER: readonly Cell[] = [
  "Asset tag",
  "Hostname",
  "Operating system",
  "Disk encryption",
  "Last check-in",
];
const endpointRow = (n: number): Cell[] => {
  const host = `ws-${pad(n, 4)}`;
  const off = (UNENCRYPTED_ENDPOINTS as readonly string[]).includes(host);
  return [
    `QSS-EP-${pad(n, 4)}`,
    host,
    n % 5 === 0 ? "Windows 10 22H2" : "Windows 11 23H2",
    off ? "Off" : "On",
    `2026-11-${pad(1 + (n % 27), 2)}`,
  ];
};

const endpointInventory = xlsxFile(
  {
    path: "spreadsheets/endpoint-inventory-2026-11.xlsx",
    kind: "spreadsheet",
    title: "Endpoint inventory, November 2026",
  },
  [
    {
      name: "Endpoints",
      rows: [ENDPOINT_HEADER, ...Array.from({ length: 240 }, (_, at) => endpointRow(at + 1))],
    },
  ],
);

export const STRUCTURED_FILES: readonly PackFile[] = [
  exceptionProcedure,
  scannedAccessLog,
  endpointInventory,
];

/**
 * A minimal PDF writer for test fixtures: each page shows its lines in Helvetica, one of the
 * standard fonts, so nothing is embedded and PDF.js needs no font file. Test code only.
 */

const LINE_HEIGHT = 16;
const TOP = 760;

/** A PDF string literal with `\`, `(` and `)` escaped. */
const pdfString = (text: string) => `(${text.replace(/[\\()]/g, (c) => `\\${c}`)})`;

function contentStream(lines: readonly string[]): string {
  const shown = lines.map(
    (line, i) => `${i === 0 ? "" : `0 -${LINE_HEIGHT} Td `}${pdfString(line)} Tj`,
  );
  return `BT /F1 12 Tf 72 ${TOP} Td ${shown.join(" ")} ET`;
}

/** A PDF with one page per entry of `pages`, each a list of lines. */
export function simplePdf(pages: readonly (readonly string[])[]): Uint8Array {
  const fontId = 3;
  const pageIds = pages.map((_, i) => 4 + i * 2);
  const objects = new Map<number, string>([
    [1, "<< /Type /Catalog /Pages 2 0 R >>"],
    [
      2,
      `<< /Type /Pages /Kids [${pageIds.map((id) => `${id} 0 R`).join(" ")}] /Count ${pages.length} >>`,
    ],
    [fontId, "<< /Type /Font /Subtype /Type1 /BaseFont /Helvetica >>"],
  ]);
  pages.forEach((lines, i) => {
    const pageId = pageIds[i] as number;
    const stream = contentStream(lines);
    objects.set(
      pageId,
      `<< /Type /Page /Parent 2 0 R /MediaBox [0 0 612 792] /Resources << /Font << /F1 ${fontId} 0 R >> >> /Contents ${pageId + 1} 0 R >>`,
    );
    objects.set(pageId + 1, `<< /Length ${stream.length} >>\nstream\n${stream}\nendstream`);
  });

  return writePdf(objects);
}

/** The objects as a PDF file with a cross-reference table; `info`, an Info dictionary. */
function writePdf(objects: ReadonlyMap<number, string>, info?: number): Uint8Array {
  let body = "%PDF-1.4\n";
  const offsets: number[] = [];
  for (const [id, object] of [...objects].sort(([a], [b]) => a - b)) {
    offsets[id] = body.length;
    body += `${id} 0 obj\n${object}\nendobj\n`;
  }
  const xrefAt = body.length;
  const size = objects.size + 1;
  const rows = offsets.slice(1).map((at) => `${String(at).padStart(10, "0")} 00000 n \n`);
  body += `xref\n0 ${size}\n0000000000 65535 f \n${rows.join("")}`;
  const infoRef = info === undefined ? "" : ` /Info ${info} 0 R`;
  body += `trailer\n<< /Size ${size} /Root 1 0 R${infoRef} >>\nstartxref\n${xrefAt}\n%%EOF\n`;
  return new TextEncoder().encode(body);
}

/**
 * A PDF of `pages` pages that are each only one image (a scan, with no text): `grey` is its
 * pixels, one ASCII byte each so the file stays text, `width` by `height`. `title` goes in its
 * Info.
 */
export function imagePdf(
  width: number,
  height: number,
  grey: string,
  title?: string,
  pages = 1,
): Uint8Array {
  const pageIds = Array.from({ length: pages }, (_, i) => 3 + i * 2);
  const imageId = 3 + pages * 2;
  const kids = pageIds.map((id) => `${id} 0 R`).join(" ");
  const objects = new Map<number, string>([
    [1, "<< /Type /Catalog /Pages 2 0 R >>"],
    [2, `<< /Type /Pages /Kids [${kids}] /Count ${pages} >>`],
  ]);
  const content = `q ${width} 0 0 ${height} 72 600 cm /Im1 Do Q`;
  for (const id of pageIds) {
    objects.set(
      id,
      `<< /Type /Page /Parent 2 0 R /MediaBox [0 0 612 792] /Resources << /XObject << /Im1 ${imageId} 0 R >> >> /Contents ${id + 1} 0 R >>`,
    );
    objects.set(id + 1, `<< /Length ${content.length} >>\nstream\n${content}\nendstream`);
  }
  objects.set(
    imageId,
    `<< /Type /XObject /Subtype /Image /Width ${width} /Height ${height} /ColorSpace /DeviceGray /BitsPerComponent 8 /Length ${grey.length} >>\nstream\n${grey}\nendstream`,
  );
  if (title !== undefined) objects.set(imageId + 1, `<< /Title ${pdfString(title)} >>`);
  return writePdf(objects, title === undefined ? undefined : imageId + 1);
}

/** A one-page PDF whose content stream is `content` alone, with `xobjects` in its resources. */
function contentPdf(
  content: string,
  xobjects: ReadonlyMap<string, string> = new Map(),
): Uint8Array {
  const names = [...xobjects.keys()].map((name, i) => `/${name} ${5 + i} 0 R`).join(" ");
  const objects = new Map<number, string>([
    [1, "<< /Type /Catalog /Pages 2 0 R >>"],
    [2, "<< /Type /Pages /Kids [3 0 R] /Count 1 >>"],
    [
      3,
      `<< /Type /Page /Parent 2 0 R /MediaBox [0 0 612 792] /Resources << /XObject << ${names} >> >> /Contents 4 0 R >>`,
    ],
    [4, `<< /Length ${content.length} >>\nstream\n${content}\nendstream`],
  ]);
  for (const [i, object] of [...xobjects.values()].entries()) objects.set(5 + i, object);
  return writePdf(objects);
}

/** A scan painted as an inline image (`BI … ID … EI`): `hex` is its 8-bit grey pixels in hex. */
export function inlineImagePdf(width: number, height: number, hex: string): Uint8Array {
  return contentPdf(
    `q ${width} 0 0 ${height} 72 600 cm BI /W ${width} /H ${height} /CS /G /BPC 8 /F /AHx ID ${hex}> EI Q`,
  );
}

/** A scan painted as a stencil mask (`/ImageMask true`): `hex` is its one-bit rows in hex. */
export function maskPdf(width: number, height: number, hex: string): Uint8Array {
  const data = `${hex}>`;
  const mask = `<< /Type /XObject /Subtype /Image /Width ${width} /Height ${height} /ImageMask true /BitsPerComponent 1 /Filter /ASCIIHexDecode /Length ${data.length} >>\nstream\n${data}\nendstream`;
  return contentPdf(`q ${width} 0 0 ${height} 72 600 cm /Mk1 Do Q`, new Map([["Mk1", mask]]));
}

import type { PDFPageProxy } from "unpdf/pdfjs";
import type { Pixels } from "#src/ocr/png.ts";

/** A PDF.js text item: its text, where it ends a line, its width and its place on the page. */
interface TextItem {
  readonly str: string;
  readonly hasEOL: boolean;
  readonly width: number;
  readonly height: number;
  readonly transform: readonly number[];
}

/** A gap wider than this share of the text's height between two items is a space (#271). */
const SPACE_GAP = 0.15;

/**
 * One page's text: PDF.js text items in order, with a line break wherever PDF.js ends a line or
 * the next item sits on another line, and a space between two items on one line when their
 * positions leave a gap and neither brings its own (#271, audit I9: items split mid-line were
 * glued together).
 */
export function itemsText(items: readonly unknown[]): string {
  let text = "";
  let last: TextItem | undefined;
  for (const raw of items) {
    if (typeof raw !== "object" || raw === null || !("str" in raw)) continue;
    const item = raw as TextItem;
    if (last !== undefined && !last.hasEOL && item.str !== "") {
      const [, , , , lastX = 0, lastY = 0] = last.transform;
      const [, , , , x = 0, y = 0] = item.transform;
      const height = Math.max(last.height, item.height, 1);
      const spaced = /\s$/.test(text) || /^\s/.test(item.str);
      if (Math.abs(y - lastY) > height / 2) text += "\n";
      else if (!spaced && x - (lastX + last.width) > height * SPACE_GAP) text += " ";
    }
    text += item.str + (item.hasEOL ? "\n" : "");
    if (item.str !== "" || item.hasEOL) last = item;
  }
  return text;
}

/** PDF.js's `OPS.paintImageXObject`, passed in so this module loads no PDF.js of its own. */
type PaintImage = number;

/**
 * The largest image a page paints, as PDF.js decoded it, or undefined when it paints none that
 * PDF.js decoded to pixels. For a page with no text, so OCR can read a scan (#271).
 */
export async function largestImage(
  page: PDFPageProxy,
  paintImage: PaintImage,
): Promise<Pixels | undefined> {
  const ops = await page.getOperatorList();
  let best: Pixels | undefined;
  for (const [i, fn] of ops.fnArray.entries()) {
    if (fn !== paintImage) continue;
    const name = ops.argsArray[i]?.[0];
    if (typeof name !== "string") continue;
    const store = name.startsWith("g_") ? page.commonObjs : page.objs;
    if (!store.has(name)) continue;
    const image = store.get(name) as Partial<Pixels> | null;
    const { width = 0, height = 0, kind = 0, data } = image ?? {};
    if (data === undefined || ![1, 2, 3].includes(kind)) continue;
    if (best === undefined || width * height > best.width * best.height) {
      best = { width, height, kind, data };
    }
  }
  return best;
}

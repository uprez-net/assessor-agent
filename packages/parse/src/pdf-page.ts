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

/** PDF.js's image paint operators (`OPS`), passed in so this module loads no PDF.js of its own. */
export interface PaintOps {
  /** `paintImageXObject`: an image object, by name. */
  readonly image: number;
  /** `paintInlineImageXObject`: the image itself. */
  readonly inline: number;
  /** `paintImageMaskXObject`: a one-bit stencil, by name or with its bits. */
  readonly mask: number;
}

type ImageLike = Partial<Pixels> & { readonly data?: unknown };

const asImage = (value: unknown): ImageLike | undefined =>
  typeof value === "object" && value !== null ? (value as ImageLike) : undefined;

/** A decoded object of the page, by the name a paint operation gives. */
function stored(page: PDFPageProxy, name: unknown): ImageLike | undefined {
  if (typeof name !== "string") return undefined;
  const store = name.startsWith("g_") ? page.commonObjs : page.objs;
  return store.has(name) ? asImage(store.get(name)) : undefined;
}

/**
 * The image one paint operation draws, as PDF.js decoded it. A stencil mask paints where its bit
 * is 0, and one-bit grey (kind 1) is white where its bit is set, so a mask's bits are read as
 * one-bit grey: ink on white, as a scan is.
 */
function paintedImage(
  page: PDFPageProxy,
  fn: number,
  arg: unknown,
  ops: PaintOps,
): ImageLike | undefined {
  if (fn === ops.image) return stored(page, arg);
  if (fn === ops.inline) return asImage(arg);
  if (fn !== ops.mask) return undefined;
  const ref = asImage(arg);
  const mask = typeof ref?.data === "string" ? stored(page, ref.data) : ref;
  return mask === undefined ? undefined : { ...mask, kind: 1 };
}

/**
 * The largest image a page paints (an image object, an inline image or a stencil mask), as
 * PDF.js decoded it, or undefined when it paints none that PDF.js decoded to pixels. For a page
 * with no text, so OCR can read a scan (#271).
 */
export async function largestImage(page: PDFPageProxy, ops: PaintOps): Promise<Pixels | undefined> {
  const list = await page.getOperatorList();
  let best: Pixels | undefined;
  for (const [i, fn] of list.fnArray.entries()) {
    const image = paintedImage(page, fn, list.argsArray[i]?.[0], ops);
    const { width = 0, height = 0, kind = 0, data } = image ?? {};
    if (!(data instanceof Uint8Array || data instanceof Uint8ClampedArray)) continue;
    if (![1, 2, 3].includes(kind)) continue;
    if (best === undefined || width * height > best.width * best.height) {
      best = { width, height, kind, data };
    }
  }
  return best;
}

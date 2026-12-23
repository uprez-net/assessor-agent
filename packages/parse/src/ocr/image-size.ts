import { err, type MediaType, ok, type ParseLimits, type Result } from "@aa/core";
import { PARSE_ERRORS } from "#src/errors.ts";
import { MEDIA } from "#src/media-types.ts";

/** An image's size in pixels, as its own header states it. */
export interface ImageSize {
  readonly width: number;
  readonly height: number;
}

const view = (bytes: Uint8Array) => new DataView(bytes.buffer, bytes.byteOffset, bytes.byteLength);
const fits = (bytes: Uint8Array, at: number, length: number) =>
  at >= 0 && at + length <= bytes.byteLength;

/** PNG: the IHDR chunk must come first, right after the signature. */
function pngSize(bytes: Uint8Array): ImageSize | undefined {
  if (!fits(bytes, 8, 16)) return undefined;
  const ihdr = String.fromCharCode(...bytes.subarray(12, 16));
  if (ihdr !== "IHDR") return undefined;
  return { width: view(bytes).getUint32(16), height: view(bytes).getUint32(20) };
}

/** JPEG start-of-frame markers: SOF0 to SOF15 but DHT (C4), JPG (C8) and DAC (CC). */
const isStartOfFrame = (marker: number) =>
  marker >= 0xc0 && marker <= 0xcf && marker !== 0xc4 && marker !== 0xc8 && marker !== 0xcc;
/** Markers with no length field: TEM and RST0 to RST7. */
const standsAlone = (marker: number) => marker === 0x01 || (marker >= 0xd0 && marker <= 0xd7);
const START_OF_SCAN = 0xda;
/**
 * The markers a decoder accepts before the first scan (libjpeg's `read_markers`): SOF0 to SOF15
 * with DHT, JPG and DAC, DQT, DNL, DRI, APP0 to APP15, COM, and the stand-alone ones. Anything
 * else, a stuffed `FF 00` or a reserved marker included, is not walked past: a lenient walk could
 * read a frame a strict decoder never sees, or miss the one it decodes.
 */
const isHeaderMarker = (marker: number) =>
  (marker >= 0xc0 && marker <= 0xcf) ||
  marker === 0xdb ||
  marker === 0xdc ||
  marker === 0xdd ||
  (marker >= 0xe0 && marker <= 0xef) ||
  marker === 0xfe ||
  standsAlone(marker);

/**
 * JPEG: walks the marker segments up to the first scan and takes the largest frame any
 * start-of-frame header in them declares; a marker no decoder accepts there gives no size. A frame of height 0 (set later by a DNL marker) has
 * no size known up front, so it gives none.
 */
function jpegSize(bytes: Uint8Array): ImageSize | undefined {
  const data = view(bytes);
  let size: ImageSize | undefined;
  let at = 2;
  while (fits(bytes, at, 2)) {
    if (bytes[at] !== 0xff) return undefined;
    const marker = bytes[at + 1] as number;
    if (marker === 0xff) {
      at += 1;
      continue;
    }
    if (marker === START_OF_SCAN) return size;
    if (!isHeaderMarker(marker)) return undefined;
    if (standsAlone(marker)) {
      at += 2;
      continue;
    }
    if (!fits(bytes, at + 2, 2)) return undefined;
    const length = data.getUint16(at + 2);
    if (length < 2) return undefined;
    if (isStartOfFrame(marker)) {
      if (!fits(bytes, at + 4, 5)) return undefined;
      const frame = { width: data.getUint16(at + 7), height: data.getUint16(at + 5) };
      if (frame.height === 0) return undefined;
      size = size === undefined ? frame : largest(size, frame);
    }
    at += 2 + length;
  }
  return undefined;
}

const largest = (a: ImageSize, b: ImageSize): ImageSize => ({
  width: Math.max(a.width, b.width),
  height: Math.max(a.height, b.height),
});

const TIFF_WIDTH = 256;
const TIFF_LENGTH = 257;
const TIFF_SHORT = 3;
const TIFF_LONG = 4;

/**
 * TIFF: the first image's ImageWidth and ImageLength tags (the OCR engine reads the first image
 * of a TIFF only). BigTIFF, tags of any other type and a tag given twice give no size: libtiff
 * keeps the first of two and a reader could keep the last, so no honest writer sends both.
 */
function tiffSize(bytes: Uint8Array): ImageSize | undefined {
  if (!fits(bytes, 0, 8)) return undefined;
  const little = bytes[0] === 0x49;
  const data = view(bytes);
  if (data.getUint16(2, little) !== 42) return undefined;
  const directory = data.getUint32(4, little);
  if (!fits(bytes, directory, 2)) return undefined;
  const count = data.getUint16(directory, little);
  const tags = new Map<number, number>();
  for (let i = 0; i < count; i++) {
    const entry = directory + 2 + i * 12;
    if (!fits(bytes, entry, 12)) return undefined;
    const tag = data.getUint16(entry, little);
    const type = data.getUint16(entry + 2, little);
    if (tag !== TIFF_WIDTH && tag !== TIFF_LENGTH) continue;
    if (tags.has(tag)) return undefined;
    if (data.getUint32(entry + 4, little) !== 1) return undefined;
    if (type === TIFF_SHORT) tags.set(tag, data.getUint16(entry + 8, little));
    else if (type === TIFF_LONG) tags.set(tag, data.getUint32(entry + 8, little));
    else return undefined;
  }
  const width = tags.get(TIFF_WIDTH);
  const height = tags.get(TIFF_LENGTH);
  return width === undefined || height === undefined ? undefined : { width, height };
}

const READERS: ReadonlyMap<MediaType, (bytes: Uint8Array) => ImageSize | undefined> = new Map([
  [MEDIA.png, pngSize],
  [MEDIA.jpeg, jpegSize],
  [MEDIA.tiff, tiffSize],
]);

/** True for a picture wider, taller or larger than the image limits allow. */
export const breaksImageLimits = ({ width, height }: ImageSize, limits: ParseLimits): boolean =>
  Math.max(width, height) > limits.maxImageSide || width * height > limits.maxImagePixels;

/**
 * The size an image's header declares, checked against the image limits before anything decodes
 * it. A header that cannot be read, or that declares no pixels, is unreadable; a picture wider,
 * taller or larger than the limits allow breaks the image limit (`PARSE_ERRORS.imageLimit`).
 */
export function checkImageSize(
  mediaType: MediaType,
  bytes: Uint8Array,
  limits: ParseLimits,
): Result<ImageSize> {
  const size = READERS.get(mediaType)?.(bytes);
  if (size === undefined || size.width === 0 || size.height === 0) {
    return err(PARSE_ERRORS.unreadable);
  }
  return breaksImageLimits(size, limits) ? err(PARSE_ERRORS.imageLimit) : ok(size);
}

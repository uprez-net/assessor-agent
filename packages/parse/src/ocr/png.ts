import { zlibSync } from "fflate";

/** Pixels as PDF.js decodes an image: 1-bit grey (rows padded to bytes), 8-bit RGB or RGBA. */
export interface Pixels {
  readonly width: number;
  readonly height: number;
  /** PDF.js `ImageKind`: 1 grey at one bit a pixel, 2 RGB, 3 RGBA. */
  readonly kind: number;
  readonly data: Uint8Array | Uint8ClampedArray;
}

const CRC_TABLE = Uint32Array.from({ length: 256 }, (_, n) => {
  let c = n;
  for (let k = 0; k < 8; k++) c = c & 1 ? 0xedb88320 ^ (c >>> 1) : c >>> 1;
  return c >>> 0;
});

/** PNG's CRC-32 of a chunk's type and data: a checksum, not cryptography. */
function crc32(bytes: Uint8Array): number {
  let c = 0xffffffff;
  for (const byte of bytes) c = (CRC_TABLE[(c ^ byte) & 0xff] as number) ^ (c >>> 8);
  return (c ^ 0xffffffff) >>> 0;
}

function chunk(type: string, data: Uint8Array): Uint8Array {
  const out = new Uint8Array(12 + data.length);
  const view = new DataView(out.buffer);
  view.setUint32(0, data.length);
  out.set(new TextEncoder().encode(type), 4);
  out.set(data, 8);
  view.setUint32(8 + data.length, crc32(out.subarray(4, 8 + data.length)));
  return out;
}

/** One-bit grey rows as 8-bit grey: PDF.js sets a bit for white. */
function expandBits(pixels: Pixels): Uint8Array {
  const rowBytes = Math.ceil(pixels.width / 8);
  const grey = new Uint8Array(pixels.width * pixels.height);
  for (let y = 0; y < pixels.height; y++) {
    for (let x = 0; x < pixels.width; x++) {
      const bit = ((pixels.data[y * rowBytes + (x >> 3)] ?? 0) >> (7 - (x & 7))) & 1;
      grey[y * pixels.width + x] = bit ? 255 : 0;
    }
  }
  return grey;
}

/**
 * The pixels as a PNG the OCR engine reads (#271): no filter, deflated with fflate. Built in
 * memory for one page at a time and never written anywhere.
 */
export function encodePng(pixels: Pixels): Uint8Array {
  const { width, height, kind } = pixels;
  const channels = kind === 3 ? 4 : kind === 2 ? 3 : 1;
  const samples = kind === 1 ? expandBits(pixels) : pixels.data;
  const stride = width * channels;
  const raw = new Uint8Array((stride + 1) * height);
  for (let y = 0; y < height; y++) {
    raw.set(samples.subarray(y * stride, (y + 1) * stride), y * (stride + 1) + 1);
  }
  const header = new Uint8Array(13);
  const view = new DataView(header.buffer);
  view.setUint32(0, width);
  view.setUint32(4, height);
  header.set([8, channels === 4 ? 6 : channels === 3 ? 2 : 0, 0, 0, 0], 8);
  const signature = Uint8Array.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]);
  const parts = [
    signature,
    chunk("IHDR", header),
    chunk("IDAT", zlibSync(raw)),
    chunk("IEND", new Uint8Array()),
  ];
  const png = new Uint8Array(parts.reduce((sum, part) => sum + part.length, 0));
  let at = 0;
  for (const part of parts) {
    png.set(part, at);
    at += part.length;
  }
  return png;
}

import { foldersOf } from "#src/installer/layout.ts";

/**
 * A reproducible `.tar.gz` (ustar) for the self-extracting `install.sh`: entries sorted, owner
 * root, every time the release's SOURCE_DATE_EPOCH, and a gzip header with no time and a fixed
 * OS byte. The same files and epoch always give the same bytes, on any build machine.
 */

/** One file of the archive, by `/`-separated path. */
export interface TarFile {
  readonly path: string;
  readonly mode: number;
  readonly data: Uint8Array;
}

const BLOCK = 512;
const NAME_MAX = 100;
const PREFIX_MAX = 155;
const encoder = new TextEncoder();

/** `value` in octal, zero-padded to `width - 1` digits and NUL-terminated, as ustar stores numbers. */
const octal = (value: number, width: number): string =>
  `${value.toString(8).padStart(width - 1, "0")}\0`;

/** Splits a path over ustar's `prefix` and `name` fields; throws when it fits neither way. */
export function splitPath(path: string): { prefix: string; name: string } {
  if (encoder.encode(path).length <= NAME_MAX) return { prefix: "", name: path };
  for (let at = path.indexOf("/"); at !== -1; at = path.indexOf("/", at + 1)) {
    const prefix = path.slice(0, at);
    const name = path.slice(at + 1);
    if (encoder.encode(prefix).length <= PREFIX_MAX && encoder.encode(name).length <= NAME_MAX) {
      return { prefix, name };
    }
  }
  throw new Error(`path too long for a tar header: ${path}`);
}

function header(path: string, mode: number, size: number, type: "0" | "5", mtime: number) {
  const block = new Uint8Array(BLOCK);
  const put = (text: string, at: number) => block.set(encoder.encode(text), at);
  const { prefix, name } = splitPath(path);
  put(name, 0);
  put(octal(mode, 8), 100);
  put(octal(0, 8), 108);
  put(octal(0, 8), 116);
  put(octal(size, 12), 124);
  put(octal(mtime, 12), 136);
  put("        ", 148);
  put(type, 156);
  put("ustar\u000000", 257);
  put("root", 265);
  put("root", 297);
  put(prefix, 345);
  const sum = block.reduce((total, byte) => total + byte, 0);
  put(`${sum.toString(8).padStart(6, "0")}\0 `, 148);
  return block;
}

/** The uncompressed tar of `files`, with an entry for every folder they sit in. */
export function tarOf(files: readonly TarFile[], mtime: number): Uint8Array<ArrayBuffer> {
  const sorted = [...files].sort((a, b) => (a.path < b.path ? -1 : a.path > b.path ? 1 : 0));
  const blocks: Uint8Array[] = [];
  for (const folder of foldersOf(sorted.map((file) => file.path))) {
    blocks.push(header(`${folder}/`, 0o755, 0, "5", mtime));
  }
  for (const file of sorted) {
    blocks.push(header(file.path, file.mode, file.data.length, "0", mtime));
    const padded = new Uint8Array(Math.ceil(file.data.length / BLOCK) * BLOCK);
    padded.set(file.data);
    blocks.push(padded);
  }
  blocks.push(new Uint8Array(BLOCK * 2));
  return Buffer.concat(blocks);
}

/** gzip's OS byte for Unix: the same on every build machine. */
const GZIP_OS_UNIX = 3;

/** gzip with a header that carries no time and always names Unix as the OS. */
export function gzipStable(data: Uint8Array<ArrayBuffer>): Uint8Array {
  const out = Bun.gzipSync(data, { level: 9 });
  out.fill(0, 4, 8);
  out[9] = GZIP_OS_UNIX;
  return out;
}

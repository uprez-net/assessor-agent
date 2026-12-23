/**
 * Byte units. The spec writes its limits in decimal units ("200 MB per file", "2 GB total
 * uncompressed", "RSS passes 512 MB") and spells out binary units where it means them ("64 MiB",
 * "100 KiB"), so MB and GB are 10^6 and 10^9, KiB and MiB 2^10 and 2^20.
 */
export const KiB = 1024;
export const MiB = 1024 * KiB;
export const MB = 1_000_000;
export const GB = 1_000_000_000;

const SIZE_UNITS = ["bytes", "KB", "MB", "GB", "TB"];

/** "1.4 MB": a size in bytes, in 1,024s, as the app and the terminal show a file's or a model's. */
export function sizeText(bytes: number): string {
  let value = bytes;
  let unit = 0;
  while (value >= 1024 && unit < SIZE_UNITS.length - 1) {
    value /= 1024;
    unit += 1;
  }
  return unit === 0 ? `${bytes} bytes` : `${value.toFixed(value < 10 ? 1 : 0)} ${SIZE_UNITS[unit]}`;
}

/** "128k": a token count as a model list shows a context window, in thousands from 1,000. */
export const tokensText = (tokens: number): string =>
  tokens < 1000 ? String(tokens) : `${Math.round(tokens / 1000)}k`;

/** How the app writes dates and sizes, one way everywhere (P14-T4). */

/** "2026-12-21": the day of an ISO instant. */
export const dayOf = (instant: string | undefined): string => instant?.slice(0, 10) ?? "";

const UNITS = ["bytes", "KB", "MB", "GB", "TB"];

/** "1.4 MB": a size in bytes, in 1,024s. */
export function sizeText(bytes: number): string {
  let value = bytes;
  let unit = 0;
  while (value >= 1024 && unit < UNITS.length - 1) {
    value /= 1024;
    unit += 1;
  }
  return unit === 0 ? `${bytes} bytes` : `${value.toFixed(value < 10 ? 1 : 0)} ${UNITS[unit]}`;
}

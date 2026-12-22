/**
 * Inline images up to this size, shown by the HTML through their Content-ID, are a logo or a
 * signature, not evidence (#271): skipped rather than read by OCR.
 */
export const INLINE_IMAGE_MAX_BYTES = 100_000;

const TNEF_OR_SMIME_TYPES = new Set([
  "application/ms-tnef",
  "application/vnd.ms-tnef",
  "application/pkcs7-mime",
  "application/x-pkcs7-mime",
  "application/pkcs7-signature",
  "application/x-pkcs7-signature",
]);
const TNEF_OR_SMIME_NAME = /^(?:winmail\.dat|smime\.p7[ms])$|\.p7[cms]$/i;

/**
 * A TNEF (`winmail.dat`) or S/MIME part, by its type or its name: nothing here reads either, so
 * the part is recorded as unsupported rather than guessed at (#271).
 */
export const isTnefOrSmime = (name: string | null | undefined, mimeType: string | undefined) =>
  TNEF_OR_SMIME_TYPES.has((mimeType ?? "").toLowerCase()) || TNEF_OR_SMIME_NAME.test(name ?? "");

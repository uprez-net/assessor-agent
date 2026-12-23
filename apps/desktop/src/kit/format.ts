/** How the app writes dates and sizes, one way everywhere (P14-T4). */

/** "2026-12-21": the day of an ISO instant. */
export const dayOf = (instant: string | undefined): string => instant?.slice(0, 10) ?? "";

/** "1.4 MB": one definition, in `@aa/core`, shared with the terminal's model lists. */
export { sizeText } from "@aa/core";

import type { CallValues } from "#src/connectors/calls.ts";
import { textAt } from "#src/connectors/cloud/fields.ts";

/** The next page is asked for with the token at `from` in the reply, sent as `to`. */
export const token =
  (from: string, to: string) =>
  (reply: unknown): CallValues | undefined => {
    const next = textAt(reply, from);
    return next === undefined ? undefined : { [to]: next };
  };

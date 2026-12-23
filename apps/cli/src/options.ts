import { IsmId, IsmVersion, MAX_PARALLEL, MAX_SEARCH_HITS, PlainDate } from "@aa/core";
import { InvalidArgumentError } from "@commander-js/extra-typings";

/** Parses `--ism <version>`: an ISM release as ASD dates it. */
export function parseIsmVersion(value: string): IsmVersion {
  const parsed = IsmVersion.safeParse(value);
  if (!parsed.success) throw new InvalidArgumentError("expected YYYY.MM or YYYY.MM.DD");
  return parsed.data;
}

/** Help text of every `--json` option of the engagement commands. */
export const JSON_HELP = "print the result (or the error) as JSON";

/** Help text of every `--engagement <id>` option. */
export const ENGAGEMENT_HELP = "engagement id";

/** Parses a day option (`--as-of`, `--due`): an ISO date, YYYY-MM-DD. */
export function parseDate(value: string): PlainDate {
  const parsed = PlainDate.safeParse(value);
  if (!parsed.success) throw new InvalidArgumentError("expected a date as YYYY-MM-DD");
  return parsed.data;
}

/** Parses `--limit <n>`: 1 to `MAX_SEARCH_HITS`. */
export function parseLimit(value: string): number {
  const limit = Number(value);
  if (!Number.isSafeInteger(limit) || limit < 1 || limit > MAX_SEARCH_HITS) {
    throw new InvalidArgumentError(`expected a whole number from 1 to ${MAX_SEARCH_HITS}`);
  }
  return limit;
}

/** Help text of every `--parallel <n>` option (BUILD-SPEC, Concurrency). */
export const PARALLEL_HELP = `model requests at once, 1 to ${MAX_PARALLEL} (default 1; up to the server's slots)`;

/** An option parser for a whole number from 1 to `max`. */
export const wholeNumberUpTo =
  (max: number) =>
  (value: string): number => {
    const n = Number(value);
    if (!Number.isSafeInteger(n) || n < 1 || n > max) {
      throw new InvalidArgumentError(`expected a whole number from 1 to ${max}`);
    }
    return n;
  };

/** Parses `--parallel <n>`: 1 to `MAX_PARALLEL`. */
export const parseParallel = wholeNumberUpTo(MAX_PARALLEL);

/** An option parser from a schema: `expected` says what the option takes when a value fails. */
export const parsedBy =
  <T>(schema: { safeParse(value: string): { success: boolean; data?: T } }, expected: string) =>
  (value: string): T => {
    const parsed = schema.safeParse(value);
    if (!parsed.success) throw new InvalidArgumentError(`expected ${expected}`);
    return parsed.data as T;
  };

const parseIsmId = parsedBy(IsmId, "an ISM id such as ISM-1690");

/** `--control <ism-id>`, which may be given more than once. */
export const addIsmId = (value: string, previous: IsmId[] | undefined): IsmId[] => [
  ...(previous ?? []),
  parseIsmId(value),
];

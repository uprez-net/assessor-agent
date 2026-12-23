/**
 * Reading a provider's list, which is not trusted to have the shape its documentation shows:
 * every field is checked before use, and anything odd is treated as missing.
 */

export type Fields = Readonly<Record<string, unknown>>;

export const record = (value: unknown): Fields | undefined =>
  typeof value === "object" && value !== null && !Array.isArray(value)
    ? (value as Fields)
    : undefined;

export const list = (value: unknown): readonly unknown[] => (Array.isArray(value) ? value : []);

export const text = (value: unknown): string | undefined =>
  typeof value === "string" && value.length > 0 ? value : undefined;

/** A positive whole number, or undefined (0 often means "not known" in these lists). */
export const count = (value: unknown): number | undefined =>
  typeof value === "number" && Number.isSafeInteger(value) && value > 0 ? value : undefined;

export const strings = (value: unknown): string[] =>
  list(value).filter((item): item is string => typeof item === "string");

/** A Unix time in seconds from seconds, milliseconds or an ISO date, or undefined. */
export function unixSeconds(value: unknown): number | undefined {
  if (typeof value === "number" && Number.isFinite(value) && value > 0) {
    return Math.floor(value > 1e11 ? value / 1000 : value);
  }
  if (typeof value !== "string") return undefined;
  const ms = Date.parse(value);
  return Number.isFinite(ms) && ms > 0 ? Math.floor(ms / 1000) : undefined;
}

/** The entries of an OpenAI-shaped list (`{ data: [...] }`) or Ollama's (`{ models: [...] }`). */
export function entriesOf(body: unknown): readonly Fields[] {
  const fields = record(body);
  const entries = list(fields?.data).length > 0 ? fields?.data : fields?.models;
  return list(entries).flatMap((entry): Fields[] => {
    const item = record(entry);
    return item === undefined ? [] : [item];
  });
}

/** A provider's prefix that is not part of the model name used in calls (Gemini's `models/`). */
const PREFIX = "models/";

/** An entry's model id as calls spell it, or undefined when it has none. */
export function idOf(entry: Fields): string | undefined {
  const raw = text(entry.id) ?? text(entry.name) ?? text(entry.model);
  return raw?.startsWith(PREFIX) ? raw.slice(PREFIX.length) : raw;
}

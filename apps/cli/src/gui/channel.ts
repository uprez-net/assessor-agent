import {
  type AaError,
  aaError,
  err,
  exitCodeFor,
  GUI_MAX_LINE,
  type GuiEvent,
  GuiRequest,
  ok,
  type Result,
} from "@aa/core";

/**
 * The desktop sidecar's channel (P14-T2): newline-delimited JSON, requests on stdin and events on
 * stdout. Nothing else is ever written to stdout, so every line the app reads is an event.
 */

/** Where events go: one line each. */
export type Emit = (event: GuiEvent) => void;

/** Frames each event as one line of JSON for `write`. */
export const lineEmitter =
  (write: (line: string) => void): Emit =>
  (event) =>
    write(`${JSON.stringify(event)}\n`);

export const BAD_JSON = aaError("USER_INVALID_ARGUMENT", "The request is not one line of JSON");
export const BAD_REQUEST = aaError(
  "USER_INVALID_ARGUMENT",
  "The request is not one the desktop sidecar takes",
);
export const LINE_TOO_LONG = aaError(
  "USER_INVALID_ARGUMENT",
  "The request is longer than the channel takes",
);

/** A request line parsed and checked against `GuiRequest`; anything else is refused. */
export function parseRequest(line: string): Result<GuiRequest> {
  if (line.length > GUI_MAX_LINE) return err(LINE_TOO_LONG);
  let value: unknown;
  try {
    value = JSON.parse(line);
  } catch {
    return err(BAD_JSON);
  }
  const parsed = GuiRequest.safeParse(value);
  return parsed.success ? ok(parsed.data) : err(BAD_REQUEST);
}

/** The id a malformed line carries, if it has one, so its refusal can name the request. */
export function requestIdOf(line: string): number | undefined {
  try {
    const value: unknown = JSON.parse(line);
    if (typeof value !== "object" || value === null || !("id" in value)) return undefined;
    const { id } = value;
    return Number.isSafeInteger(id) && typeof id === "number" && id >= 0 ? id : undefined;
  } catch {
    return undefined;
  }
}

/** An error as an event: its code, the exit code `aa` would end with, and its fixed message. */
export function errorEvent(error: AaError, requestId?: number): GuiEvent {
  return {
    event: "error",
    ...(requestId !== undefined && { requestId }),
    code: error.code,
    exitCode: exitCodeFor(error.code) as 1 | 2 | 3,
    message: error.message,
  };
}

/**
 * The lines of `stream`, as text without their line ends. A line longer than `max` is cut off at
 * `max` characters (and refused by `parseRequest`); the rest of it, up to its line end, is dropped.
 */
export async function* readLines(
  stream: ReadableStream<Uint8Array>,
  max = GUI_MAX_LINE,
): AsyncGenerator<string> {
  const decoder = new TextDecoder();
  let pending = "";
  let dropping = false;
  for await (const bytes of stream) {
    pending += decoder.decode(bytes, { stream: true });
    let end = pending.indexOf("\n");
    while (end !== -1) {
      const line = pending.slice(0, end).replace(/\r$/, "");
      pending = pending.slice(end + 1);
      if (!dropping && line !== "") yield line;
      dropping = false;
      end = pending.indexOf("\n");
    }
    if (pending.length > max) {
      if (!dropping) yield pending.slice(0, max + 1);
      dropping = true;
      pending = "";
    }
  }
  pending += decoder.decode();
  if (!dropping && pending.trim() !== "") yield pending;
}

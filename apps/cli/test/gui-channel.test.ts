import { describe, expect, test } from "bun:test";
import { aaError, GUI_MAX_LINE, GuiEvent, GuiRequest } from "@aa/core";
import fc from "fast-check";
import {
  BAD_JSON,
  BAD_REQUEST,
  errorEvent,
  LINE_TOO_LONG,
  lineEmitter,
  parseRequest,
  readLines,
  requestIdOf,
} from "#src/gui/channel.ts";

const streamOf = (chunks: readonly string[]) => {
  const encoder = new TextEncoder();
  return new ReadableStream<Uint8Array>({
    start(controller) {
      for (const chunk of chunks) controller.enqueue(encoder.encode(chunk));
      controller.close();
    },
  });
};

const collect = async (stream: ReadableStream<Uint8Array>, max?: number) => {
  const lines: string[] = [];
  for await (const line of readLines(stream, max)) lines.push(line);
  return lines;
};

/** `text` cut at the given offsets, so lines arrive split across chunks as a pipe may split them. */
const cut = (text: string, at: readonly number[]) => {
  const points = [...new Set(at.map((n) => n % (text.length + 1)))].sort((a, b) => a - b);
  const chunks: string[] = [];
  let start = 0;
  for (const point of points) {
    chunks.push(text.slice(start, point));
    start = point;
  }
  chunks.push(text.slice(start));
  return chunks;
};

describe("the sidecar channel's framing", () => {
  test("reassembles every line however the pipe splits it (fast-check)", async () => {
    const line = fc
      .string({ maxLength: 40 })
      .filter((s) => !s.includes("\n") && !s.includes("\r") && s !== "");
    await fc.assert(
      fc.asyncProperty(
        fc.array(line, { maxLength: 12 }),
        fc.array(fc.nat(), { maxLength: 8 }),
        async (lines, at) => {
          const text = lines.map((l) => `${l}\n`).join("");
          expect(await collect(streamOf(cut(text, at)))).toEqual(lines);
        },
      ),
    );
  });

  test("reads a last line with no line end, CRLF ends and multi-byte characters split mid-way", async () => {
    const bytes = new TextEncoder().encode("é\r\nfin");
    const stream = new ReadableStream<Uint8Array>({
      start(controller) {
        controller.enqueue(bytes.slice(0, 1));
        controller.enqueue(bytes.slice(1));
        controller.close();
      },
    });
    expect(await collect(stream)).toEqual(["é", "fin"]);
  });

  test("cuts a line longer than the limit, which parseRequest then refuses, and goes on", async () => {
    const lines = await collect(streamOf(["x".repeat(30), "yy\n", "ok\n"]), 10);
    expect(lines).toHaveLength(2);
    expect(lines[0]?.length).toBe(11);
    expect(lines[1]).toBe("ok");
    expect(parseRequest("x".repeat(GUI_MAX_LINE + 1))).toEqual({ ok: false, error: LINE_TOO_LONG });
  });

  test("events are one JSON line each and parse back to the same event", () => {
    const written: string[] = [];
    const emit = lineEmitter((line) => written.push(line));
    const event = GuiEvent.parse({ event: "stage", label: "Hashing\nfiles" });
    emit(event);
    expect(written).toEqual([`${JSON.stringify(event)}\n`]);
    expect(written[0]?.split("\n")).toHaveLength(2);
    expect(GuiEvent.parse(JSON.parse(written[0] ?? ""))).toEqual(event);
  });
});

describe("requests", () => {
  test("a well-formed request parses; malformed JSON and unknown requests are refused", () => {
    expect(parseRequest('{"id":1,"request":"listEngagements"}')).toEqual({
      ok: true,
      value: { id: 1, request: "listEngagements" },
    });
    expect(parseRequest("{")).toEqual({ ok: false, error: BAD_JSON });
    expect(parseRequest('{"id":1,"request":"rm -rf"}')).toEqual({ ok: false, error: BAD_REQUEST });
    expect(parseRequest('{"id":1,"request":"cancel","extra":true}')).toEqual({
      ok: false,
      error: BAD_REQUEST,
    });
    expect(parseRequest('{"id":-1,"request":"cancel"}')).toEqual({ ok: false, error: BAD_REQUEST });
  });

  test("no string that is not a request parses as one (fast-check)", () => {
    fc.assert(
      fc.property(fc.string(), (text) => {
        const parsed = parseRequest(text);
        if (parsed.ok) expect(GuiRequest.safeParse(JSON.parse(text)).success).toBe(true);
      }),
    );
  });

  test("a refused line names its request when it carries a usable id", () => {
    expect(requestIdOf('{"id":7,"request":"nope"}')).toBe(7);
    expect(requestIdOf('{"id":"7"}')).toBeUndefined();
    expect(requestIdOf("not json")).toBeUndefined();
    expect(requestIdOf("[1]")).toBeUndefined();
  });

  test("an idle delay outside 1 to 1,440 minutes is refused", () => {
    for (const minutes of [0, 1_441, 1.5]) {
      expect(parseRequest(JSON.stringify({ id: 1, request: "setIdleMinutes", minutes })).ok).toBe(
        false,
      );
    }
    expect(
      parseRequest(JSON.stringify({ id: 1, request: "setIdleMinutes", minutes: 1_440 })).ok,
    ).toBe(true);
  });
});

describe("errors keep the CLI's exit codes", () => {
  test.each([
    ["USER_INVALID_ARGUMENT", 1],
    ["SECURITY_HOSTED_PROVIDER_REFUSED", 2],
    ["INTERNAL_IO", 3],
  ] as const)("%s exits %d, with its fixed message and no cause", (code, exitCode) => {
    const event = errorEvent(aaError(code, "Fixed text", new Error("secret cause")), 4);
    expect(event).toEqual({ event: "error", requestId: 4, code, exitCode, message: "Fixed text" });
    expect(JSON.stringify(event)).not.toContain("secret cause");
  });
});

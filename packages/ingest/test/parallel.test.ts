import { describe, expect, test } from "bun:test";
import { readdir } from "node:fs/promises";
import { availableParallelism } from "node:os";
import { unwrap, verified } from "@aa/audit/testing";
import { type AuditEvent, type IngestReport, MAX_INGEST_ATTEMPTS } from "@aa/core";
import { evidenceParser, MAX_PARSE_WORKERS, parseWorkersOf } from "#src/index.ts";
import {
  copyOf,
  evidenceFolder,
  ingest,
  ingestEngagement,
  recording,
  storedFiles,
  textParser,
} from "./support/engagement.ts";

/**
 * Parsing in parallel (#270): several files are parsed at once, but recorded and audited in the
 * walk's order, so the report, the rows and the audit log are those of a serial run; one parse
 * that times out or crashes stops no other.
 */
const FILES: Record<string, string> = Object.fromEntries(
  Array.from({ length: 12 }, (_, n) => [
    `f${String(n).padStart(2, "0")}.txt`,
    n === 3 ? "FAIL:timeout" : n === 7 ? "FAIL:crashed" : `Synthetic file ${n}\nSecond line ${n}`,
  ]),
);

/** The text parser, each parse held for a while that varies by file, counting parses in flight. */
function slowParser() {
  const { parse } = textParser();
  let running = 0;
  const seen = { most: 0 };
  const slow = evidenceParser(async (job) => {
    running += 1;
    seen.most = Math.max(seen.most, running);
    await Bun.sleep((job.bytes.byteLength * 7) % 23);
    running -= 1;
    return parse(job);
  }, parse.maxInputBytes);
  return { parse: slow, seen };
}

/** What a run recorded, without the ids, times and hashes that differ between runs. */
function shape(report: IngestReport, events: readonly { event: AuditEvent }[]) {
  const { engagementId: _id, ...rest } = report;
  const audited = events.map(({ event }) =>
    event.action === "evidence.ingested"
      ? [event.action, event.payload.originalPath, event.payload.parseStatus, event.payload.chunks]
      : [event.action],
  );
  return { report: rest, audited };
}

async function run(parseWorkers: number) {
  const { engagement, events } = recording(await ingestEngagement());
  const { parse, seen } = slowParser();
  const report = unwrap(
    await ingest(engagement, await evidenceFolder(FILES), { parse, parseWorkers }),
  );
  const stored = [...(await storedFiles(engagement)).values()].map((file) => [
    file.originalPath,
    file.parseStatus,
    file.parseFailure,
  ]);
  return { ...shape(report, events), stored, seen, engagement };
}

describe("ingest with parallel parses", () => {
  test("records and audits exactly what a serial run does, in the same order", async () => {
    const serial = await run(1);
    const parallel = await run(4);
    expect(serial.seen.most).toBe(1);
    if (availableParallelism() > 1) expect(parallel.seen.most).toBeGreaterThan(1);
    expect(parallel.report).toEqual(serial.report);
    expect(parallel.audited).toEqual(serial.audited);
    expect(parallel.stored.sort()).toEqual(serial.stored.sort());
    expect(await verified(parallel.engagement)).toMatchObject({ status: "intact" });
  });

  test("a second ingest at once waits, so it never sweeps away the first one's copies (#302)", async () => {
    const { engagement, events } = recording(await ingestEngagement());
    const { parse } = slowParser();
    const texts = Object.entries(FILES).filter(([, text]) => !text.startsWith("FAIL"));
    const folder = await evidenceFolder(Object.fromEntries(texts));
    const run = () => ingest(engagement, folder, { parse, parseWorkers: 4 });
    const [first, second] = (await Promise.all([run(), run()])).map(unwrap);
    expect(first).toMatchObject({ discarded: 0, stored: texts.length, complete: true });
    expect(second).toMatchObject({ discarded: 0, stored: 0, complete: true });
    expect(events.map(({ event }) => event.action)).not.toContain("evidence.discarded");
    for (const file of (await storedFiles(engagement)).values()) {
      expect((await copyOf(engagement, file)).byteLength).toBeGreaterThan(0);
    }
  });

  test("an ingest stopped while it waits ends at once, with nothing taken (#302)", async () => {
    const { engagement, events } = recording(await ingestEngagement());
    const folder = await evidenceFolder({ "a.txt": "Synthetic file" });
    const gate = Promise.withResolvers<void>();
    const { parse } = textParser();
    const held = evidenceParser(async (job) => {
      await gate.promise;
      return parse(job);
    }, parse.maxInputBytes);
    const first = ingest(engagement, folder, { parse: held });
    const stop = new AbortController();
    const second = ingest(engagement, folder, { parse, signal: stop.signal });
    stop.abort();
    expect(unwrap(await second)).toMatchObject({ complete: false, found: 0, stored: 0 });
    expect(events).toEqual([]);
    gate.resolve();
    expect(unwrap(await first)).toMatchObject({ complete: true, stored: 1 });
  });

  test("a parse that times out or crashes stops no other file", async () => {
    const { report, stored } = await run(4);
    const parsed = stored.filter(([, status]) => status === "parsed");
    expect(parsed).toHaveLength(Object.keys(FILES).length - 2);
    // A timeout is the machine's, so the file is left for a later run; a crash is the file's.
    const left = MAX_INGEST_ATTEMPTS > 1 ? 1 : 0;
    expect(report.problems.filter((problem) => problem.status === "not_stored")).toHaveLength(left);
  });
});

describe("ingest with parallel parses, stopped", () => {
  test("Ctrl-C keeps what was recorded and removes every copy taken ahead of the stop", async () => {
    const { engagement, events } = recording(await ingestEngagement());
    const stop = new AbortController();
    const { parse } = textParser();
    let parses = 0;
    const stopping = evidenceParser(async (job) => {
      parses += 1;
      if (parses === 3) stop.abort();
      await Bun.sleep(5);
      return parse(job);
    }, parse.maxInputBytes);
    const folder = await evidenceFolder(FILES);
    const options = { parse: stopping, parseWorkers: 4, signal: stop.signal };
    const report = unwrap(await ingest(engagement, folder, options));
    expect(report.complete).toBe(false);
    const files = await storedFiles(engagement);
    const copies = (await readdir(engagement.store.paths.evidence)).sort();
    expect(copies).toEqual([...files.values()].map((file) => `${file.blobId}.enc`).sort());
    const discarded = events.filter(({ event }) => event.action === "evidence.discarded");
    expect(discarded.length).toBeGreaterThan(0);
    expect(await verified(engagement)).toMatchObject({ status: "intact" });
  });
});

describe("parseWorkersOf", () => {
  test.each([
    [undefined, 8, 1],
    [4, 8, 4],
    [4, 2, 2],
    [99, 64, MAX_PARSE_WORKERS],
    [0, 8, 1],
    [1.5, 8, 1],
  ])("%p asked on %p CPUs gives %p (default: what the memory budget holds)", (n, cpus, expected) =>
    expect(parseWorkersOf(n, cpus)).toBe(expected),
  );
});

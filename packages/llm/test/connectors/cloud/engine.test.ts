import { describe, expect, test } from "bun:test";
import { aaError, err, ok, type Result } from "@aa/core";
import fc from "fast-check";
import { NOT_SET } from "#src/connectors/calls.ts";
import { type Ask, asker, cloudDocument, listAll } from "#src/connectors/cloud/engine.ts";
import { fieldText, found } from "#src/connectors/cloud/fields.ts";
import type { CloudRead } from "#src/connectors/cloud/types.ts";
import { VERCEL_CALLS } from "#src/connectors/vercel/table.ts";
import { linesOf, provider, RANGE, unwrapped } from "./support.ts";

const AT = { ...RANGE, scope: { team: "t" } };
const HEAD = { provider: "Example", source: "example/t" };
const READ: CloudRead = {
  path: "identity/members.txt",
  title: "Members",
  category: "identity",
  call: "members",
  values: ({ scope }) => ({ team: scope.team }),
  list: "members",
  next: (reply) => {
    const [after] = found(reply, "after");
    return after === undefined ? undefined : { after };
  },
  fields: ["name", "added=at@ms"],
};
const NO_ACCESS = aaError("USER_ACCESS_REFUSED", "no");

async function documentOf(ask: Ask, read: Partial<CloudRead> = {}) {
  const { bytes, cut } = unwrapped(await cloudDocument(ask, { ...READ, ...read }, AT, HEAD));
  return { text: new TextDecoder().decode(bytes), cut };
}

describe("fields of a reply", () => {
  test("a path looks through lists and every value of an object", () => {
    const reply = {
      zones: { a: { hosts: [{ n: 1 }, { n: 2 }] }, b: { hosts: [{ n: 3 }] }, c: {} },
    };
    expect(found(reply, "zones.*.hosts.n")).toEqual([1, 2, 3]);
    expect(found({ a: null, b: "" }, "a")).toEqual([]);
    expect(found({}, "constructor.name")).toEqual([]);
  });

  test("a value is drawn as its field asks", () => {
    expect(fieldText({ at: 0 }, "made=at@ms")).toBe("made: 1970-01-01T00:00:00.000Z");
    expect(fieldText({ at: 1.5 }, "at@s")).toBe("at: 1970-01-01T00:00:01.500Z");
    expect(fieldText({ at: "soon" }, "at@ms")).toBe("at: soon");
    expect(fieldText({ at: "never" }, "at@s")).toBe("at: never");
    expect(fieldText({ p: "%7B%22a%22%7D" }, "p@uri")).toBe('p: {"a"}');
    expect(fieldText({ s: { log: 1, trace: 2 } }, "s@names")).toBe("s: log, trace");
    expect(fieldText({ on: false, list: [{ a: 1 }] }, "list")).toBe('list: {"a":1}');
    expect(fieldText({ on: false }, "on")).toBe("on: false");
    expect(fieldText({}, "on")).toBeUndefined();
  });

  test("fast-check: whatever a value holds, it stays one line", () => {
    fc.assert(
      fc.property(fc.string({ unit: "binary" }), (value) => {
        expect(fieldText({ value }, "value") ?? "").not.toMatch(/[\r\n\u0085\u2028\u2029]/);
      }),
    );
  });
});

describe("a document", () => {
  test("holds every page's items, only the fields named, and the same bytes each time", async () => {
    const asked: unknown[] = [];
    const ask: Ask = async (call, values) => {
      asked.push([call, values]);
      return ok(
        "after" in values
          ? { members: [{ name: "Ben", at: 0 }] }
          : { members: [{ name: "Ana", password: "DROPPED" }], after: "2" },
      );
    };
    const { text, cut } = await documentOf(ask);
    expect(asked).toEqual([
      ["members", { team: "t" }],
      ["members", { team: "t", after: "2" }],
    ]);
    expect(text).toBe(
      [
        "Example: Members",
        "Source: example/t",
        "Read with: members",
        "Fields kept, left out of a line where the provider gave none: name, added",
        "Lines: 2",
        "",
        "name: Ana",
        "name: Ben; added: 1970-01-01T00:00:00.000Z",
        "",
      ].join("\n"),
    );
    expect(cut).toBe(false);
    expect((await documentOf(ask)).text).toBe(text);
  });

  test("a log says the time it was asked for, and an empty listing says so", async () => {
    const { text } = await documentOf(async () => ok({}), { ranged: true });
    expect(text).toContain("Time range asked for: 2026-01-01T00:00:00Z to 2026-01-31T00:00:00Z");
    expect(linesOf(text)).toEqual(["The provider listed nothing."]);
  });

  test("what cannot be read to its end says that it was cut off", async () => {
    const endless = await documentOf(async () => ok({ members: [{ name: "x" }], after: "again" }));
    expect(endless.cut).toBe(true);
    expect(endless.text).toContain("cut off here: the provider has more");
    const elsewhere = await documentOf(async () => ok({ members: [{ name: "x" }] }), {
      next: () => "unreachable",
    });
    expect(elsewhere.cut).toBe(true);
    const long = Array.from({ length: 6_000 }, (_, name) => ({ name }));
    const { text, cut } = await documentOf(async () => ok({ members: long }));
    expect(cut).toBe(true);
    expect(linesOf(text)).toHaveLength(5_000);
  });

  test("asks about each parent in turn, and one that cannot be read is a line", async () => {
    const answers: Record<string, Result<unknown>> = {
      a: ok({ rules: [{ rule: "r1" }, { rule: "r2" }] }),
      b: ok({ rules: [] }),
      c: err(NO_ACCESS),
      d: err(NOT_SET),
      e: ok({ rules: [{ other: 1 }] }),
    };
    const ask: Ask = async (call, values) =>
      call === "buckets"
        ? ok({ buckets: Object.keys(answers) })
        : (answers[String(values.bucket)] ?? err(NOT_SET));
    const { text } = await documentOf(ask, {
      each: [
        {
          call: "buckets",
          list: "buckets",
          as: (item) => ({ bucket: item }),
          label: "bucket=",
        },
      ],
      call: "rules",
      list: "rules",
      values: undefined as never,
      fields: ["rule"],
    });
    expect(text).toContain("Read with: buckets, then rules");
    expect(linesOf(text)).toEqual([
      "bucket: a; rule: r1",
      "bucket: a; rule: r2",
      "bucket: b; none",
      "bucket: c; could not be read with this key",
      "bucket: d; not set",
      "bucket: e; not set",
    ]);
  });

  test("a listing that fails as a whole gives no document, unless it only was never set", async () => {
    const refused = await cloudDocument(async () => err(NO_ACCESS), READ, AT, HEAD);
    expect(refused.ok).toBe(false);
    expect(linesOf((await documentOf(async () => err(NOT_SET))).text)).toEqual(["not set"]);
  });

  test("a whole listing can be had as items", async () => {
    const ask: Ask = async (_, { after }) =>
      ok(after === undefined ? { members: [1], after: "2" } : { members: [2] });
    expect(unwrapped(await listAll(ask, READ, { team: "t" }))).toEqual({
      items: [1, 2],
      cut: false,
    });
  });

  test("a whole listing says when it was cut short, and not when it just fits", async () => {
    const of = async (length: number) => {
      const members = Array.from({ length }, (_, n) => n + 1);
      const { items, cut } = unwrapped(await listAll(async () => ok({ members }), READ));
      return [items.length, cut];
    };
    expect(await of(5_000)).toEqual([5_000, false]);
    expect(await of(5_001)).toEqual([5_000, true]);
  });
});

describe("asking a provider", () => {
  test("waits when it is told to slow down, then gives up", async () => {
    let calls = 0;
    provider(() => {
      calls += 1;
      return calls < 3 ? new Response("", { status: 429 }) : Response.json({ ok: 1 });
    });
    const ask = asker(VERCEL_CALLS, { waitsMs: [1, 1] });
    expect(unwrapped(await ask("token", {}))).toEqual({ ok: 1 });
    calls = -10;
    const refused = await ask("token", {});
    expect(refused.ok ? "" : refused.error.code).toBe("INTERNAL_CONNECTOR_LIMITED");
  });

  test("a stop once it waits ends the wait, and nothing more is asked", async () => {
    const requests = provider(() => new Response("", { status: 429 }));
    const stop = new AbortController();
    const waiting = Promise.withResolvers<void>();
    const listen = stop.signal.addEventListener.bind(stop.signal);
    // The wait is what listens to the signal itself: a request listens to one made from it.
    stop.signal.addEventListener = (...args: Parameters<typeof listen>) => {
      listen(...args);
      waiting.resolve();
    };
    const ask = asker(VERCEL_CALLS, { waitsMs: [60_000, 60_000], signal: stop.signal });
    const running = ask("token", {});
    await waiting.promise;
    expect(requests).toHaveLength(1);
    stop.abort();
    const stopped = await running;
    expect(stopped.ok ? "" : stopped.error.code).toBe("USER_CANCELLED");
    expect(requests).toHaveLength(1);
  });

  test("a stop before it waits is seen, and nothing more is asked", async () => {
    const stop = new AbortController();
    const requests = provider(() => {
      stop.abort();
      return new Response("", { status: 429 });
    });
    const ask = asker(VERCEL_CALLS, { waitsMs: [60_000, 60_000], signal: stop.signal });
    const stopped = await ask("token", {});
    expect(stopped.ok ? "" : stopped.error.code).toBe("USER_CANCELLED");
    expect(requests).toHaveLength(1);
  });

  test("a call that the table does not have is never sent", async () => {
    const requests = provider(() => Response.json({}));
    const refused = await asker(VERCEL_CALLS, {})("deleteProject", { projectId: "p" });
    expect(refused.ok ? "" : refused.error.code).toBe("SECURITY_CONNECTOR_REFUSED");
    expect(requests).toEqual([]);
  });

  test("an answer that is not what was asked for is an error, not an empty document", async () => {
    provider(() => new Response("<html>"));
    const refused = await asker(VERCEL_CALLS, {})("token", {});
    expect(refused.ok ? "" : refused.error.code).toBe("INTERNAL_CONNECTOR_FAILED");
  });
});

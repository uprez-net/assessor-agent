import { describe, expect, test } from "bun:test";
import { checkNetwork, LOOPBACK_CLIENT, offLoopback } from "#src/checks/network.ts";
import { memoryRepo } from "#src/repo.ts";
import { cleanFiles, repoWith, rulesOf } from "./support.ts";

const planted = (code: string) =>
  checkNetwork(repoWith({ "packages/ingest/src/planted.ts": code }));

describe("check:network", () => {
  test("passes on a clean repo", () => {
    expect(checkNetwork(memoryRepo(cleanFiles())).violations).toEqual([]);
  });

  test.each([
    ["fetch(url);", "network/fetch"],
    ["await globalThis.fetch(url);", "network/fetch"],
    ["const ws = new WebSocket(url);", "network/socket-api"],
    ["const x = new XMLHttpRequest();", "network/socket-api"],
    ["const e = new EventSource(url);", "network/socket-api"],
    ["Bun.connect({ hostname, port });", "network/bun-api"],
    ["Bun.listen({ port });", "network/bun-api"],
    ["Bun.serve({ fetch: handler });", "network/bun-api"],
    ["await Bun.udpSocket({});", "network/bun-api"],
    ['Bun["connect"]({ hostname, port });', "network/bun-api"],
    ["Bun?.serve({ port });", "network/bun-api"],
    ["const db = new Bun.SQL(url);", "network/bun-api"],
    ["await Bun.sql`select 1`;", "network/bun-api"],
    ['Bun.s3.file("x");', "network/bun-api"],
    ["const c = new Bun.S3Client(o);", "network/bun-api"],
    ['await Bun.redis.get("k");', "network/bun-api"],
    ["const r = new Bun.RedisClient(url);", "network/bun-api"],
    ['import { connect, listen } from "bun";', "network/bun-api"],
    ['import { serve as start } from "bun";', "network/bun-api"],
    ['import { udpSocket, type Serve } from "bun";', "network/bun-api"],
    ['import { s3, S3Client } from "bun";', "network/bun-api"],
    ['import { redis, RedisClient } from "bun";', "network/bun-api"],
    ['export { connect } from "bun";', "network/bun-api"],
    ['import * as B from "bun"; B.connect(o);', "network/bun-api"],
    ['import B from "bun"; B["listen"](o);', "network/bun-api"],
    ['const { connect } = require("bun");', "network/bun-api"],
    ['const B = await import("bun"); B.serve(o);', "network/bun-api"],
    ["const { serve } = Bun;", "network/bun-api"],
    ['const f = globalThis["fetch"];', "network/fetch"],
    ["function makeClient(fetchImpl = fetch) {}", "network/fetch"],
    ["const f = fetch;", "network/fetch"],
    ["await fetch?.(url);", "network/fetch"],
    ["await fetch.call(null, url);", "network/fetch"],
    ["const pick = ok ? fetch : other;", "network/fetch"],
    ["const x = { fetch };", "network/fetch"],
    ['import { lookup } from "node:dns";', "network/module"],
    ['import { resolve4 } from "dns/promises";', "network/module"],
    ['import { request } from "undici";', "network/module"],
    ['import net from "net";', "network/module"],
    ['import { request } from "node:http";', "network/module"],
    ['import * as https from "node:https";', "network/module"],
    ['import tls from "tls";', "network/module"],
    ['import { createSocket } from "node:dgram";', "network/module"],
    ['const h2 = await import("node:http2");', "network/module"],
    ['const net = require("node:net");', "network/module"],
    ['import.meta.require("node:net");', "network/module"],
    ['const tls = import.meta["require"]("node:tls");', "network/module"],
    ['const { connect } = import.meta.require("bun");', "network/bun-api"],
  ])("fails on %s", (code, rule) => {
    const report = planted(`export const before = 1;\n${code}\n`);
    expect([...new Set(rulesOf(report))]).toEqual([rule]);
    expect(report.violations[0]?.line).toBe(2);
    expect(report.violations[0]?.file).toBe("packages/ingest/src/planted.ts");
  });

  test("the WebDriver client may fetch, but only on 127.0.0.1; no other app file may", () => {
    const client = (code: string) =>
      checkNetwork(repoWith({ [LOOPBACK_CLIENT]: code })).violations.map((v) => v.rule);
    expect(
      // biome-ignore lint/suspicious/noTemplateCurlyInString: the string is source code under test
      client('const DRIVER = "http://127.0.0.1:4444";\nawait fetch(`${DRIVER}/session`);'),
    ).toEqual([]);
    expect(client('await fetch("https://example.com/x");')).toEqual(["network/loopback-only"]);
    expect(client('const DRIVER = "http://localhost:4444";')).toEqual(["network/loopback-only"]);
    expect(
      rulesOf(checkNetwork(repoWith({ "apps/desktop/test/e2e/other.ts": "await fetch(DRIVER);" }))),
    ).toEqual(["network/fetch"]);
    expect(offLoopback("a\nb http://127.0.0.1.evil:1 c")).toEqual([
      { line: 2, address: "http://127.0.0.1.evil:1" },
    ]);
  });

  test("allows network access in packages/llm", () => {
    const report = checkNetwork(
      repoWith({ "packages/llm/src/client.ts": 'import "node:https";\nawait fetch(url);\n' }),
    );
    expect(report.violations).toEqual([]);
  });

  test("reports both rules for fetch imported from bun", () => {
    expect(rulesOf(planted('import { fetch } from "bun";\n'))).toEqual([
      "network/bun-api",
      "network/fetch",
    ]);
  });

  test("allows object keys, members and type members named fetch, and harmless bun imports", () => {
    const report = planted(
      [
        'import { file, type BunFile } from "bun";',
        "const server = { fetch: handler, port };",
        "const cached = cache.fetch(key);",
        "const maybe = cache?.fetch(key);",
        "interface Handler { fetch?: () => void; }",
        "const b = Bun.file(p);",
      ].join("\n"),
    );
    expect(report.violations).toEqual([]);
  });

  test("ignores banned words in comments and strings, and method calls named fetch", () => {
    const report = checkNetwork(
      repoWith({
        "packages/ingest/src/ok.ts": [
          "// fetch(url) and new WebSocket(url) are banned here",
          "/* import net from 'node:net'; */",
          'const message = "do not call fetch( or Bun.serve";',
          "const cached = cache.fetch(key);",
        ].join("\n"),
      }),
    );
    expect(report.violations).toEqual([]);
  });

  test("scans every code file in a workspace, tests and fixtures included", () => {
    const report = checkNetwork(
      repoWith({
        "packages/ingest/lib/net.ts": 'import net from "node:net";\n',
        "packages/ingest/index.ts": "fetch(u);\n",
        "packages/ingest/scripts/pull.mjs": "fetch(u);\n",
        "packages/ingest/bench/run.cjs": 'require("http");\n',
        "packages/ingest/test/live.test.ts": "await fetch(mockUrl);\n",
        "packages/ingest/test/fixtures/hostile.ts": "fetch(u);\n",
        "packages/ingest/node_modules/x/index.js": "fetch(u);\n",
        "packages/ingest/dist/out.js": "fetch(u);\n",
      }),
    );
    expect(report.violations.map((v) => v.file).sort()).toEqual([
      "packages/ingest/bench/run.cjs",
      "packages/ingest/index.ts",
      "packages/ingest/lib/net.ts",
      "packages/ingest/scripts/pull.mjs",
      "packages/ingest/test/fixtures/hostile.ts",
      "packages/ingest/test/live.test.ts",
    ]);
  });

  test("checks apps too", () => {
    const report = checkNetwork(repoWith({ "apps/cli/src/bad.ts": "fetch(update);\n" }));
    expect(rulesOf(report)).toEqual(["network/fetch"]);
  });
});

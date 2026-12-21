import { type BannedPattern, nodeModule, scanBanned, valueUse } from "#src/banned.ts";
import { inParameterScope } from "#src/params.ts";
import type { Repo } from "#src/repo.ts";
import type { CheckReport } from "#src/types.ts";

/** The only workspace allowed to talk to the network (BUILD-SPEC P1, boundary 2). */
const NETWORK_WORKSPACE = "packages/llm";

const outsideLlm = (pattern: Omit<BannedPattern, "exempt">): BannedPattern => ({
  ...pattern,
  exempt: [NETWORK_WORKSPACE],
});

/**
 * Bun APIs that open connections. `sql`/`SQL` are here because Bun's SQL client also speaks
 * Postgres and MySQL; check:location separately keeps it inside packages/store.
 */
const NETWORK_BUN_APIS = [
  "connect",
  "listen",
  "serve",
  "udpSocket",
  "fetch",
  "dns",
  "sql",
  "SQL",
  "s3",
  "S3Client",
  "redis",
  "RedisClient",
];

/**
 * Files that hand `Bun` itself to a helper on purpose: the parse child's network refusal, which
 * pins each refused API, and the tests that probe it and that check Bun.main cannot steer a thread.
 */
const BUN_PROBES = [
  "packages/core/src/offline.ts",
  "packages/core/test/support/network-probe.ts",
  "packages/core/test/support/offline-probe.ts",
  "packages/parse/test/ocr-script.test.ts",
];

/**
 * The desktop app's end-to-end WebDriver client (#246): the one file outside packages/llm that may
 * call fetch, and only to tauri-driver on this machine. Every address written in it must be on
 * 127.0.0.1, which checkNetwork enforces (decision 0010, approved 21 December 2026).
 */
export const LOOPBACK_CLIENT = "apps/desktop/test/e2e/webdriver.ts";
const LOOPBACK = "http://127.0.0.1:";

/** The addresses in the loopback client that are not on 127.0.0.1, by line. */
export function offLoopback(text: string): { line: number; address: string }[] {
  const found: { line: number; address: string }[] = [];
  text.split("\n").forEach((line, index) => {
    for (const match of line.matchAll(/\b[a-z][a-z0-9+.-]*:\/\/[^\s"'`]*/gi)) {
      if (!match[0].startsWith(LOOPBACK)) found.push({ line: index + 1, address: match[0] });
    }
  });
  return found;
}

/** Globals that open connections, other than fetch. */
const SOCKET_GLOBALS = ["WebSocket", "XMLHttpRequest", "EventSource"];

/**
 * Network bans apply to every code file of every workspace except packages/llm, tests
 * included, so CI never reaches the network.
 */
export const NETWORK_PATTERNS: readonly BannedPattern[] = [
  {
    rule: "network/fetch",
    message: "fetch is only allowed in packages/llm",
    exempt: [NETWORK_WORKSPACE, LOOPBACK_CLIENT],
    // `typeof fetch` reads a type, and `({ fetch }) => …` names a parameter: neither calls it.
    token: new RegExp(String.raw`(?<!\btypeof\s+)(?:${valueUse("fetch")})`, "g"),
    tokenExcept: inParameterScope,
    hostApi: { globalThis: ["fetch"] },
  },
  outsideLlm({
    rule: "network/socket-api",
    message: "WebSocket, XMLHttpRequest and EventSource are only allowed in packages/llm",
    token: new RegExp(`\\b(?:${SOCKET_GLOBALS.join("|")})\\b`, "g"),
    hostApi: { globalThis: SOCKET_GLOBALS },
  }),
  outsideLlm({
    rule: "network/bun-api",
    message: `Bun's network APIs (${NETWORK_BUN_APIS.join(", ")}) are only allowed in packages/llm`,
    hostApi: { Bun: NETWORK_BUN_APIS },
  }),
  {
    rule: "network/bun-api",
    message:
      "outside packages/llm, Bun may only be used by naming a property: an alias, a spread or passing Bun on hides whether a network API is reached",
    exempt: [NETWORK_WORKSPACE, ...BUN_PROBES],
    hostEscape: ["Bun"],
  },
  outsideLlm({
    rule: "network/module",
    message:
      "net, http, https, tls, dgram, http2, dns and undici are only allowed in packages/llm (type-only imports included)",
    ref: nodeModule("net", "http", "https", "tls", "dgram", "http2", "dns", "undici"),
  }),
];

/** check:network — no network access outside packages/llm (BUILD-SPEC P1). */
export function checkNetwork(repo: Repo): CheckReport {
  const loopback = offLoopback(repo.readText(LOOPBACK_CLIENT) ?? "").map(({ line, address }) => ({
    file: LOOPBACK_CLIENT,
    line,
    rule: "network/loopback-only",
    message: `the WebDriver client may only reach ${LOOPBACK}<port>, not ${address}`,
  }));
  return { violations: [...scanBanned(repo, NETWORK_PATTERNS), ...loopback] };
}

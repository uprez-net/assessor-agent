import { onTestFinished } from "bun:test";
import type { MockModelServer } from "./mock-server.ts";

/**
 * Test-only: stands in for the internet so the adapter can be tested against hosted providers
 * with no real network. Until the current test ends, the global `fetch` sends every https request
 * to the local mock server instead, keeping its path, and records the URL the adapter asked for.
 * A request to any other non-loopback URL fails, so a test can never reach a real host.
 */
export interface HostedRoute {
  /** Every https URL the adapter asked for, in order. */
  readonly asked: string[];
}

/** The fetch the module found, restored when each routed test ends (routes may nest in a test). */
const realFetch = globalThis.fetch;

const isLoopback = (url: URL) => url.hostname === "127.0.0.1" || url.hostname === "[::1]";

export function routeHostedTo(server: Pick<MockModelServer, "baseUrl">): HostedRoute {
  onTestFinished(() => {
    globalThis.fetch = realFetch;
  });
  const asked: string[] = [];
  const target = new URL(server.baseUrl).origin;
  const routed = (input: string | URL | Request, init?: RequestInit) => {
    const url = new URL(input instanceof Request ? input.url : String(input));
    if (isLoopback(url)) return realFetch(input, init);
    if (url.protocol !== "https:") throw new Error(`test refused a real request to ${url.origin}`);
    asked.push(url.href);
    return realFetch(`${target}${url.pathname}${url.search}`, init);
  };
  globalThis.fetch = routed as typeof fetch;
  return { asked };
}

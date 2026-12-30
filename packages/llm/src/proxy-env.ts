import type { Environment } from "#src/api-key-lookup.ts";

/** The proxy variables Bun's `fetch` reads, each in upper and lower case (#66, requirement 2). */
const PROXY_VARIABLES = ["HTTP_PROXY", "HTTPS_PROXY", "ALL_PROXY"] as const;
const NO_PROXY = "NO_PROXY";

/** The non-empty values of `name` and its lowercase twin, which Bun reads first. */
const valuesOf = (env: Environment, name: string): string[] =>
  [name.toLowerCase(), name]
    .map((key) => (Object.hasOwn(env, key) ? env[key] : undefined))
    .filter((value): value is string => value !== undefined && value.trim() !== "");

/** True when a `NO_PROXY` list exempts `address` exactly (or everything, with `*`). */
const exempts = (list: string, address: string): boolean =>
  list
    .split(",")
    .map((entry) => entry.trim())
    .some((entry) => entry === "*" || entry === address || entry === `[${address}]`);

/**
 * True when a proxy variable could carry a request for the local `address` off the machine. Bun's
 * `fetch` sends even `http://127.0.0.1` through `HTTP_PROXY` unless `NO_PROXY` names the host, and
 * offers no per-request bypass, so a local endpoint is refused while this holds. It fails closed:
 * any proxy variable counts, whatever the scheme, and only an exact entry for the address (or `*`)
 * in every `NO_PROXY` variable that is set exempts it.
 */
export function proxyApplies(address: string, env: Environment): boolean {
  if (PROXY_VARIABLES.every((name) => valuesOf(env, name).length === 0)) return false;
  const exemptions = valuesOf(env, NO_PROXY);
  return exemptions.length === 0 || !exemptions.every((list) => exempts(list, address));
}

/**
 * The proxy a connector's request to any of `hosts` may go through, as the assessor is told and the record
 * keeps (decision 0015): its host alone, never a user name or password, and whether extra
 * certificates are trusted, with which a proxy can read what passes. Undefined for no proxy. It
 * reads the variables as Bun does: the lowercase name first, one `no_proxy` list, and an
 * `ALL_PROXY` of another kind, such as `socks5://`, left alone.
 */
export function connectorProxy(hosts: readonly string[], env: Environment): string | undefined {
  const [forAll] = valuesOf(env, "ALL_PROXY");
  const usable = forAll !== undefined && /^(?:https?:\/\/|(?!.*:\/\/))/i.test(forAll);
  const set = valuesOf(env, "HTTPS_PROXY")[0] ?? (usable ? forAll : undefined);
  if (set === undefined) return undefined;
  const entries = (valuesOf(env, NO_PROXY)[0] ?? "")
    .toLowerCase()
    .split(/[,\s]+/)
    .map((entry) => entry.replace(/^\*?\./, "").replace(/:443$/, ""));
  const isExempt = (host: string) =>
    entries.some(
      (entry) => entry === "*" || (entry !== "" && (entry === host || host.endsWith(`.${entry}`))),
    );
  if (hosts.every(isExempt)) return undefined;
  const name = URL.parse(set.includes("://") ? set : `http://${set}`)?.host ?? "";
  const extra = valuesOf(env, "NODE_EXTRA_CA_CERTS").length > 0;
  return `${name === "" ? "a proxy" : name}${extra ? ", with extra trusted certificates" : ""}`;
}

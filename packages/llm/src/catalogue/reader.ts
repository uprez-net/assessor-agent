import { type AaError, type ApiKey, aaError, err, ok, type Result } from "@aa/core";
import type { AllowedEndpoint } from "#src/allow-list.ts";
import { probeFailure } from "#src/probe.ts";
import type { AuthStyle } from "#src/provider-registry.ts";
import { guardedFetch, newMeter } from "#src/transport.ts";

/**
 * How a catalogue adapter reads a provider's lists (#264, #265): every request goes through the
 * guarded transport of every model call (redirects refused, certificates checked, only the auth
 * header and the allow-listed headers sent), at the endpoint's own origin, and sends no evidence.
 * The main list (`list`) must answer or the listing fails; the extra metadata (`extra`) is best
 * effort, so an older server that lacks it still gives its plain list.
 */
export interface CatalogueReader {
  /** `GET <base><path>`: the provider's model list. */
  list(path: string): Promise<Result<unknown>>;
  /**
   * Extra metadata, undefined on any failure. A relative path is under the endpoint's base; an
   * absolute one (`/props`) is at its origin, for the fixed paths an adapter names (a local
   * server's root, Gemini's native list); never a path from a reply.
   */
  extra(path: string, options?: ExtraOptions): Promise<unknown>;
}

export interface ExtraOptions {
  /** A JSON body, sent with POST (Ollama's `/api/show` takes the model name). */
  readonly body?: unknown;
  /** The auth style of a native API that takes the key another way. */
  readonly auth?: AuthStyle;
}

export interface ReaderSettings {
  readonly allowed: AllowedEndpoint;
  readonly apiKey: ApiKey | null;
  readonly auth: AuthStyle;
  readonly timeoutMs: number;
}

const REFUSED = (status: number): AaError =>
  aaError(
    status === 401 || status === 403 ? "USER_INVALID_ARGUMENT" : "INTERNAL_MODEL_UNAVAILABLE",
    status === 401 || status === 403
      ? `The model provider refused the API key while listing its models (HTTP ${status}); check the key`
      : `The model server refused to list its models (HTTP ${status})`,
  );
const UNREADABLE = aaError(
  "INTERNAL_MODEL_UNAVAILABLE",
  "The model server's list of models could not be read",
);

/** The endpoint narrowed to one URL of its own origin: the transport refuses any other. */
const narrowed = (allowed: AllowedEndpoint, url: string): AllowedEndpoint => ({
  origin: allowed.origin,
  base: url.split("?")[0] ?? url,
});

async function getJson(
  settings: ReaderSettings,
  allowed: AllowedEndpoint,
  url: string,
  options: ExtraOptions = {},
): Promise<Result<unknown>> {
  const meter = newMeter();
  const auth = options.auth ?? settings.auth;
  const request = guardedFetch(allowed, settings.apiKey, auth, meter);
  const timeout = AbortSignal.timeout(settings.timeoutMs);
  const post = options.body !== undefined;
  try {
    const response = await request(url, {
      signal: timeout,
      method: post ? "POST" : "GET",
      ...(post && {
        body: JSON.stringify(options.body),
        headers: { "content-type": "application/json" },
      }),
    });
    if (!response.ok) {
      await response.body?.cancel();
      return err(REFUSED(response.status));
    }
    const body: unknown = await response.json().catch(() => undefined);
    return body === undefined ? err(UNREADABLE) : ok(body);
  } catch (thrown) {
    return err(meter.refusal ?? probeFailure(thrown, timeout.aborted));
  }
}

export function catalogueReader(settings: ReaderSettings): CatalogueReader {
  const { allowed } = settings;
  return {
    list: (path) => getJson(settings, allowed, `${allowed.base}${path}`),
    async extra(path, options) {
      const url = path.startsWith("/") ? `${allowed.origin}${path}` : `${allowed.base}${path}`;
      const scope = path.startsWith("/") ? narrowed(allowed, url) : allowed;
      const answer = await getJson(settings, scope, url, options);
      return answer.ok ? answer.value : undefined;
    },
  };
}

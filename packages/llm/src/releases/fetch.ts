import { aaError, err, fromPromise, ok, type Result } from "@aa/core";

/**
 * Where `aa update` may reach (decision 0014): the project's releases on GitHub's API, their
 * files, and the one host GitHub sends a file's download on to. Nothing else, and only `https`.
 */
export interface GithubSites {
  /** The base URL of the repository's API, with a trailing `/`. */
  readonly api: string;
  /** The base URL of the releases' files, with a trailing `/`. */
  readonly files: string;
  /** The origin a file's download is redirected to. */
  readonly storage: string;
}

export const GITHUB: GithubSites = {
  api: "https://api.github.com/repos/uprez-net/assessor-agent/",
  files: "https://github.com/uprez-net/assessor-agent/releases/download/",
  storage: "https://release-assets.githubusercontent.com",
};

/** How long GitHub may stay silent: before it answers, and between two pieces of a file. */
export const SILENCE_MS = 30_000;

const UNREACHABLE = aaError(
  "INTERNAL_UPDATE_FAILED",
  "GitHub could not be reached; check the internet connection and try again",
);
const LIMITED = aaError(
  "INTERNAL_UPDATE_FAILED",
  "GitHub is limiting requests from this network; try again in an hour",
);
const NOT_SERVED = aaError("INTERNAL_UPDATE_FAILED", "GitHub did not serve the release");
const ELSEWHERE = aaError(
  "SECURITY_UPDATE_REFUSED",
  "GitHub sent the download to an unexpected address",
);
const TOO_LARGE = aaError("SECURITY_UPDATE_REFUSED", "GitHub sent more data than is allowed");
const CANCELLED = aaError("USER_CANCELLED", "The update was stopped; nothing was changed");

/** Sent with every request: no version, no platform and nothing about this computer. */
const HEADERS = { accept: "*/*", "user-agent": "assessor-agent" } as const;

export interface GuardedGet {
  readonly url: string;
  readonly maxBytes: number;
  readonly write: (chunk: Uint8Array) => void | Promise<void>;
  readonly signal?: AbortSignal | undefined;
  /** The one origin a redirect may lead to; without it every redirect is refused. */
  readonly redirectTo?: string | undefined;
  readonly silenceMs?: number | undefined;
}

const statusError = (status: number) => (status === 403 || status === 429 ? LIMITED : NOT_SERVED);

/** Where a redirect leads, when that is allowed: `https` storage, with no credentials in the URL. */
function allowedTarget(response: Response, base: string, origin: string | undefined) {
  const target = URL.parse(response.headers.get("location") ?? "", base);
  const allowed =
    target !== null && target.origin === origin && target.username === "" && target.password === "";
  return allowed ? target.href : undefined;
}

/** Reads `response` into `get.write`, counted and cut off past `maxBytes`. */
async function drain(response: Response, get: GuardedGet, alive: () => void) {
  let received = 0;
  for await (const chunk of response.body ?? []) {
    alive();
    received += chunk.byteLength;
    if (received > get.maxBytes) return err(TOO_LARGE);
    await get.write(chunk);
  }
  return ok(undefined);
}

/**
 * One GET with no key, no cookie and nothing about the engagement or the machine. Certificates
 * are always checked, a redirect is followed once and only to `redirectTo`, and a silent server
 * or a body past `maxBytes` ends it.
 */
export async function guardedGet(get: GuardedGet): Promise<Result<void>> {
  const silent = new AbortController();
  const silenceMs = get.silenceMs ?? SILENCE_MS;
  let timer = setTimeout(() => silent.abort(), silenceMs);
  const alive = () => {
    clearTimeout(timer);
    timer = setTimeout(() => silent.abort(), silenceMs);
  };
  const signal = AbortSignal.any([
    silent.signal,
    ...(get.signal === undefined ? [] : [get.signal]),
  ]);
  const send = async (url: string) => {
    const response = await fetch(url, {
      headers: HEADERS,
      redirect: "manual",
      signal,
      tls: { rejectUnauthorized: true },
    });
    alive();
    return response;
  };
  const run = async (): Promise<Result<void>> => {
    let response = await send(get.url);
    if (response.status >= 300 && response.status < 400) {
      await response.body?.cancel();
      const target = allowedTarget(response, get.url, get.redirectTo);
      if (target === undefined) return err(ELSEWHERE);
      response = await send(target);
    }
    if (response.status !== 200) {
      await response.body?.cancel();
      return err(
        response.status >= 300 && response.status < 400 ? ELSEWHERE : statusError(response.status),
      );
    }
    return drain(response, get, alive);
  };
  const done = await fromPromise(run(), () =>
    get.signal?.aborted === true ? CANCELLED : UNREACHABLE,
  );
  clearTimeout(timer);
  return done.ok ? done.value : done;
}

import { type AaError, err, fromPromise, ok, type Result } from "@aa/core";

/** How long a server may stay silent: before it answers, and between two pieces of its reply. */
export const SILENCE_MS = 30_000;

/** The user agent of every request outside the model client: no version, no platform. */
export const USER_AGENT = { "user-agent": "assessor-agent" } as const;

/** How much of a refusal is read, to tell a rate limit from missing access. */
const REFUSAL_BYTES = 4096;

/** What each way a request can fail is called, in the words of whoever asked. */
export interface GetProblems {
  readonly unreachable: AaError;
  /** A redirect that is not allowed. */
  readonly elsewhere: AaError;
  readonly tooLarge: AaError;
  readonly cancelled: AaError;
  /** An answer other than 200, by its status, headers and first words, which are never quoted. */
  readonly status: (status: number, headers: Headers, body: string) => AaError;
}

export interface GuardedGet {
  readonly url: string;
  /** The body of a read that a provider takes as a POST; a GET without one. */
  readonly body?: string | undefined;
  readonly headers: Readonly<Record<string, string>>;
  /** Headers for `url` alone: never sent on to a redirect's target. */
  readonly secretHeaders?: Readonly<Record<string, string>> | undefined;
  readonly maxBytes: number;
  readonly write: (chunk: Uint8Array) => void | Promise<void>;
  readonly signal?: AbortSignal | undefined;
  /** The one origin a redirect may lead to; without it every redirect is refused. */
  readonly redirectTo?: string | undefined;
  readonly silenceMs?: number | undefined;
}

const isRedirect = ({ status }: Response) => status >= 300 && status < 400;

/** Where a redirect leads, when that is allowed: the one origin, with no credentials in the URL. */
function allowedTarget(response: Response, base: string, origin: string | undefined) {
  const target = URL.parse(response.headers.get("location") ?? "", base);
  const allowed =
    target !== null && target.origin === origin && target.username === "" && target.password === "";
  return allowed ? target.href : undefined;
}

/** The first `REFUSAL_BYTES` or so of a refusal, as text; the rest is not read. */
async function startOf(response: Response): Promise<string> {
  const decoder = new TextDecoder();
  let text = "";
  for await (const chunk of response.body ?? []) {
    text += decoder.decode(chunk.subarray(0, REFUSAL_BYTES), { stream: true });
    if (text.length >= REFUSAL_BYTES) break;
  }
  return text;
}

/** Reads `response` into `get.write`, counted and cut off past `maxBytes`. */
async function drain(
  response: Response,
  get: GuardedGet,
  problems: GetProblems,
  alive: () => void,
): Promise<Result<Headers>> {
  let received = 0;
  for await (const chunk of response.body ?? []) {
    alive();
    received += chunk.byteLength;
    if (received > get.maxBytes) return err(problems.tooLarge);
    await get.write(chunk);
  }
  return ok(response.headers);
}

/**
 * One GET, or a read sent as a POST, with the given headers and nothing else about this computer;
 * the answer's headers come back. Certificates are always checked, a redirect is followed once, only to `redirectTo`
 * and without `secretHeaders`, and a silent server or a body past `maxBytes` ends it.
 */
export async function guardedGet(get: GuardedGet, problems: GetProblems): Promise<Result<Headers>> {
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
  const send = async (url: string, headers: Readonly<Record<string, string>>) => {
    const response = await fetch(url, {
      ...(get.body !== undefined && { method: "POST", body: get.body }),
      headers,
      redirect: "manual",
      signal,
      tls: { rejectUnauthorized: true },
    });
    alive();
    return response;
  };
  const run = async (): Promise<Result<Headers>> => {
    let response = await send(get.url, { ...get.headers, ...get.secretHeaders });
    if (isRedirect(response)) {
      await response.body?.cancel();
      const target = allowedTarget(response, get.url, get.redirectTo);
      if (target === undefined) return err(problems.elsewhere);
      response = await send(target, get.headers);
    }
    if (isRedirect(response)) {
      await response.body?.cancel();
      return err(problems.elsewhere);
    }
    if (response.status !== 200) {
      const body = await startOf(response);
      return err(problems.status(response.status, response.headers, body));
    }
    return drain(response, get, problems, alive);
  };
  const done = await fromPromise(run(), () =>
    get.signal?.aborted === true ? problems.cancelled : problems.unreachable,
  );
  clearTimeout(timer);
  return done.ok ? done.value : done;
}

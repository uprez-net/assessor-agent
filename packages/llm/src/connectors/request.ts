import { type ApiKey, aaError, ok, type Result } from "@aa/core";
import {
  type CallValues,
  type ConnectorCall,
  type ConnectorTable,
  callRequest,
  NOT_SET,
  type OutgoingRequest,
} from "#src/connectors/calls.ts";
import { type GetProblems, guardedGet, USER_AGENT } from "#src/guarded-get.ts";
import { authHeaders } from "#src/provider-registry.ts";

/**
 * True when a refusal is the provider's rate limit: 429, or a 403 that says when to come back or,
 * as GitHub's secondary limits may, says so only in its words.
 */
const isRateLimit = (status: number, headers: Headers, body: string) =>
  status === 429 ||
  (status === 403 &&
    (headers.has("retry-after") ||
      headers.get("x-ratelimit-remaining") === "0" ||
      /\brate limit/i.test(body)));

export const COLLECTION_STOPPED = aaError("USER_CANCELLED", "The collection was stopped");

const rateLimited = (provider: string) =>
  aaError(
    "INTERNAL_CONNECTOR_LIMITED",
    `${provider} is limiting requests for this key; try again later`,
  );

/** Each way a call can fail, in fixed words that hold the provider's name and nothing it sent. */
function problemsOf(
  { provider, refusal }: ConnectorTable,
  statuses: ConnectorCall["statuses"] = {},
): GetProblems {
  const failed = (message: string) => aaError("INTERNAL_CONNECTOR_FAILED", message);
  return {
    unreachable: failed(`${provider} could not be reached; check the connection and try again`),
    elsewhere: aaError(
      "SECURITY_CONNECTOR_REFUSED",
      `${provider} answered with a redirect, which is not followed`,
    ),
    tooLarge: aaError(
      "SECURITY_LIMIT_EXCEEDED",
      `${provider} sent more data than one reply may hold`,
    ),
    cancelled: COLLECTION_STOPPED,
    status: (status, headers, body) => {
      const known = statuses[status];
      if (known !== undefined) return known;
      const about = refusal?.(status, body);
      if (about === "not-set") return NOT_SET;
      if (about === "limit" || isRateLimit(status, headers, body)) return rateLimited(provider);
      if (about === "key" || (about === undefined && status === 401)) {
        return aaError(
          "USER_KEY_REFUSED",
          `${provider} did not accept the key; it may be wrong, expired or revoked`,
        );
      }
      if (about === "access" || status === 403) {
        return aaError("USER_ACCESS_REFUSED", `The key has no access to this in ${provider}`);
      }
      if (status === 404) {
        return aaError(
          "USER_NOT_FOUND",
          `${provider} has no such item, or the key has no access to it`,
        );
      }
      return failed(`${provider} answered with an error (status ${status})`);
    },
  };
}

/** A call's reply: its bytes, held in memory only, and its headers (paging, limits). */
export interface ConnectorReply {
  readonly bytes: Uint8Array;
  readonly headers: Headers;
}

/** The headers that prove who asks, made for one request and sent with it alone. */
export type Authorise = (
  request: OutgoingRequest,
) => Promise<Result<Readonly<Record<string, string>>>>;

/** Signs in with the key itself, as most providers do. */
export const bearer =
  (key: ApiKey): Authorise =>
  async () =>
    ok(authHeaders("bearer", key.reveal()));

export interface ConnectorRequest<Name extends string> {
  readonly call: Name;
  readonly values: CallValues;
  /** Absent for the one call that needs no sign-in: asking for a token. */
  readonly authorise?: Authorise | undefined;
  readonly signal?: AbortSignal | undefined;
  readonly silenceMs?: number | undefined;
}

/**
 * Makes one call of a connector's table (Amendment A8) and holds its reply in memory. Nothing goes
 * out but the key, the values, the table's headers and a fixed user agent; a call that is not in
 * the table is refused before anything is sent, and so is every redirect.
 */
export async function connectorGet<Name extends string>(
  table: ConnectorTable<Name>,
  request: ConnectorRequest<Name>,
): Promise<Result<ConnectorReply>> {
  const made = callRequest(table, request.call, request.values);
  if (!made.ok) return made;
  const signed = (await request.authorise?.(made.value)) ?? ok({});
  if (!signed.ok) return signed;
  const { maxBytes, statuses }: ConnectorCall = table.calls[request.call];
  const pieces: Uint8Array[] = [];
  const answered = await guardedGet(
    {
      url: made.value.url,
      body: made.value.body,
      headers: { ...made.value.headers, ...USER_AGENT },
      secretHeaders: signed.value,
      maxBytes,
      signal: request.signal,
      silenceMs: request.silenceMs,
      write: (piece) => void pieces.push(piece),
    },
    problemsOf(table, statuses),
  );
  return answered.ok ? ok({ bytes: Buffer.concat(pieces), headers: answered.value }) : answered;
}

import { ApiKey, aaError, err, type Result } from "@aa/core";
import { textAt } from "#src/connectors/cloud/fields.ts";
import { type Authorise, bearer } from "#src/connectors/request.ts";

const NO_TOKEN = aaError("INTERNAL_CONNECTOR_FAILED", "The provider's sign-in gave no token");
/** A token is asked for again this long before it ends. */
const SPARE_SECONDS = 300;

/**
 * Signs in with a short-lived token that `issue` asks the provider for. It is held in memory only,
 * for as long as it lasts.
 */
export function withToken(
  issue: () => Promise<Result<unknown>>,
  now: () => Temporal.Instant,
): Authorise {
  let held: { readonly authorise: Authorise; readonly until: Temporal.Instant } | undefined;
  return async (request) => {
    if (held === undefined || Temporal.Instant.compare(now(), held.until) >= 0) {
      const reply = await issue();
      if (!reply.ok) return reply;
      const token = ApiKey.from(textAt(reply.value, "access_token") ?? "");
      if (!token.ok) return err(NO_TOKEN);
      const lasts = Number(textAt(reply.value, "expires_in") ?? 0) || 0;
      const seconds = Math.max(0, Math.floor(lasts) - SPARE_SECONDS);
      held = { authorise: bearer(token.value), until: now().add({ seconds }) };
    }
    return held.authorise(request);
  };
}

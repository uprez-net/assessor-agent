import { err, ok } from "@aa/core";
import { AZURE_READS, nextPage } from "#src/connectors/azure/reads.ts";
import { AZURE_CALLS, AZURE_SIGN_IN } from "#src/connectors/azure/table.ts";
import { azureKeyOf, BAD_KEY } from "#src/connectors/cloud/credentials.ts";
import { asker, cloudDocument, listAll } from "#src/connectors/cloud/engine.ts";
import { textAt } from "#src/connectors/cloud/fields.ts";
import { withToken } from "#src/connectors/cloud/token.ts";
import type { CloudReader, CloudReaderOptions } from "#src/connectors/cloud/types.ts";

/** Reads one or more Azure subscriptions, as an application with a secret. */
export function azureReader({ key: given, now, signal }: CloudReaderOptions): CloudReader {
  const key = azureKeyOf(given.reveal());
  const issue = async () => {
    if (key === undefined) return err(BAD_KEY);
    return asker(AZURE_SIGN_IN, { signal })("token", {
      tenant: key.tenant,
      client_id: key.appId,
      client_secret: key.password,
    });
  };
  const ask = asker(AZURE_CALLS, { authorise: withToken(issue, now), signal });
  return {
    reads: AZURE_READS,
    async account() {
      const signedIn = await issue();
      return signedIn.ok ? ok(key?.appId ?? "") : signedIn;
    },
    async scopes() {
      const found = await listAll(ask, { call: "subscriptions", list: "value", next: nextPage });
      if (!found.ok) return found;
      const { items, cut } = found.value;
      const scopes = items.flatMap((item) => {
        const subscription = textAt(item, "subscriptionId");
        if (subscription === undefined) return [];
        const label = `${textAt(item, "displayName") ?? "Subscription"} (${subscription})`;
        return [{ label, source: `azure/${subscription}`, values: { subscription } }];
      });
      return ok({ scopes, cut });
    },
    document: (read, { values, source }, range) =>
      cloudDocument(ask, read, { ...range, scope: values }, { provider: "Azure", source }),
  };
}

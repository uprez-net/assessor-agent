import {
  type ApiKey,
  aaError,
  CONNECTOR_INFO,
  type Connector,
  type ConnectorConnected,
  err,
  ok,
  type Result,
} from "@aa/core";
import { confirmAuthorised, connect, connectorKey } from "#src/connectors/connect.ts";
import type { OpenEngagement } from "#src/engagement/session.ts";
import type { ActionContext } from "#src/tui/action.ts";

/** One provider an import can sign in to, and what it can be about there. */
export interface Provider<Reader, Scope> {
  readonly connector: Connector;
  /** Where its requests go, as the consent names it. */
  readonly host: string;
  /** How to make a key that only reads, in the provider's own words. */
  readonly keyHelp: string;
  /** What is said while its scopes are listed. */
  readonly listing: string;
  readonly open: (key: ApiKey) => Reader;
  readonly accountOf: (reader: Reader) => Promise<Result<string>>;
  readonly scopesOf: (reader: Reader) => Promise<Result<readonly Scope[]>>;
}

/** A provider signed in to. */
export interface SignedIn<Reader, Scope> {
  readonly account: string;
  readonly reader: Reader;
  readonly scopes: readonly Scope[];
}

/**
 * What the key reaches, and the reader that listed it. The first time, the engagement is connected;
 * later, the assessor confirms again that this network is authorised before anything is asked for.
 * A saved key that no longer works can be replaced on the spot. Null when the assessor said no.
 */
export async function signIn<Reader, Scope>(
  context: ActionContext,
  engagement: OpenEngagement,
  provider: Provider<Reader, Scope>,
  proxy: string | undefined,
): Promise<Result<SignedIn<Reader, Scope> | null>> {
  const { connector, host, keyHelp, listing, open, accountOf, scopesOf } = provider;
  const { name } = CONNECTOR_INFO[connector];
  const list = async (
    connection: ConnectorConnected,
    checked: boolean,
  ): Promise<Result<SignedIn<Reader, Scope>>> => {
    const key = await connectorKey(engagement, connection, context.deps);
    if (!key.ok) return key;
    const reader = open(key.value);
    // The key may have changed since it was connected, as one in a variable can.
    const account = checked ? ok(connection.account) : await accountOf(reader);
    if (!account.ok) return account;
    if (account.value !== connection.account) {
      const other = `The key now belongs to another ${name} account than the one connected`;
      return err(aaError("USER_KEY_REFUSED", other));
    }
    context.work.stage(listing);
    const scopes = await scopesOf(reader);
    return scopes.ok ? ok({ account: account.value, reader, scopes: scopes.value }) : scopes;
  };
  const connectAndList = async () => {
    const connection = await connect(engagement, context.deps, {
      connector,
      host,
      proxy,
      keyHelp,
      accountOf: (key) => accountOf(open(key)),
    });
    if (!connection.ok) return connection;
    return connection.value === null ? ok(null) : list(connection.value, true);
  };
  const connection = engagement.log.connectors.connected.get(connector);
  if (connection === undefined) return connectAndList();
  const authorised = await confirmAuthorised(engagement, context.deps, proxy);
  if (!authorised.ok) return authorised;
  if (!authorised.value) return ok(null);
  const listed = await list(connection, false);
  const keyFailed =
    !listed.ok && ["USER_KEY_REFUSED", "USER_NOT_FOUND"].includes(listed.error.code);
  if (!keyFailed) return listed;
  const again = await context.deps.prompter.confirm({
    message: `The saved ${name} key did not work. Connect again with a new one?`,
    help: listed.error.message,
  });
  if (!again.ok) return again;
  return again.value ? connectAndList() : ok(null);
}

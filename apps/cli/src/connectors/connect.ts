import {
  ApiKey,
  ApiKeyEnvVar,
  CONNECTOR_INFO,
  type Connector,
  type ConnectorConnected,
  type ConnectorKeySource,
  type EngagementId,
  isKeychainUnavailable,
  type KeyStorePort,
  ok,
  type Result,
} from "@aa/core";
import { connectorKeyEntryName } from "@aa/crypto";
import { readApiKey } from "@aa/llm";
import type { OpenEngagement } from "#src/engagement/session.ts";
import type { CommandDeps } from "#src/program.ts";

/**
 * Connecting an engagement to a provider (Amendment A8; decision 0015): consent, the key, a check
 * of whose key it is, then the audit entry. Nothing is asked of the provider before the consent.
 */

/** The classification of an engagement whose data needs no authorised computer or network. */
const UNCLASSIFIED = "NC";

/** Asks that this computer and network are authorised; true at once for an NC engagement. */
export async function confirmAuthorised(
  { manifest }: OpenEngagement,
  { prompter }: Pick<CommandDeps, "prompter">,
  proxy: string | undefined,
): Promise<Result<boolean>> {
  if (manifest.classification === UNCLASSIFIED) return ok(true);
  return prompter.confirm({
    message: `Are this computer and the network it is on now authorised for ${manifest.classification} information?`,
    help: `The documents will cross this network to this computer${proxy === undefined ? "" : `, through ${proxy}`}. aa cannot check this, so your answer is recorded in the audit log. If you are not sure, choose No and have the client hand you the files.`,
    initialValue: false,
    danger: true,
  });
}

/** Whether `confirmAuthorised` asked, as the records keep it: false for NC, where it does not. */
export const authorisedAsked = ({ manifest }: OpenEngagement): boolean =>
  manifest.classification !== UNCLASSIFIED;

/** Where the key is, asked; with no keychain here, only a variable can hold it. */
async function askKeySource(
  deps: CommandDeps,
  engagementId: EngagementId,
  connector: Connector,
): Promise<Result<ConnectorKeySource>> {
  const name = CONNECTOR_INFO[connector].name;
  const probe = await deps.keyStore.get(connectorKeyEntryName(engagementId, connector));
  if (!probe.ok && !isKeychainUnavailable(probe.error)) return probe;
  const from = probe.ok
    ? await deps.prompter.select({
        message: `Where is the ${name} key?`,
        choices: [
          { value: "keychain", label: "Paste it now", hint: "kept in this computer's keychain" },
          { value: "env", label: "In an environment variable", hint: "read each time, never kept" },
        ],
      })
    : ok("env");
  if (!from.ok) return from;
  if (from.value === "keychain") return ok({ from: "keychain" });
  const variable = await deps.prompter.text({
    message: "Name of the environment variable",
    help: "Set it where you start aa. Only its name is recorded.",
    validate: (value) =>
      ApiKeyEnvVar.safeParse(value).success ? undefined : "Use capital letters, digits and _",
  });
  return variable.ok ? ok({ from: "env", variable: ApiKeyEnvVar.parse(variable.value) }) : variable;
}

/** The key a connected engagement signs in with, from where its consent says it is. */
export async function connectorKey(
  { manifest }: OpenEngagement,
  { connector, key }: Pick<ConnectorConnected, "connector" | "key">,
  deps: Pick<CommandDeps, "keyStore" | "env">,
): Promise<Result<ApiKey>> {
  return readApiKey(key, connectorKeyEntryName(manifest.id, connector), deps);
}

export interface ConnectRequest {
  readonly connector: Connector;
  /** The host its requests go to, as the consent names it. */
  readonly host: string;
  readonly proxy: string | undefined;
  /** How to make a key that only reads, in the provider's own words. */
  readonly keyHelp: string;
  /** Whose key it is, asked of the provider; a key that reaches too far is refused here. */
  readonly accountOf: (key: ApiKey) => Promise<Result<string>>;
}

/** Removes a pasted key; with no keychain here, none could have been kept. */
async function removeKey(
  keyStore: KeyStorePort,
  id: EngagementId,
  connector: Connector,
): Promise<Result<void>> {
  const removed = await keyStore.delete(connectorKeyEntryName(id, connector));
  return !removed.ok && !isKeychainUnavailable(removed.error) ? removed : ok(undefined);
}

/** Connects the engagement, or null when the assessor said no. */
export async function connect(
  opened: OpenEngagement,
  deps: CommandDeps,
  { connector, host, proxy, keyHelp, accountOf }: ConnectRequest,
): Promise<Result<ConnectorConnected | null>> {
  const { name, brings } = CONNECTOR_INFO[connector];
  const { id } = opened.manifest;
  const agreed = await deps.prompter.confirm({
    message: `Connect this engagement to ${name}?`,
    help: `aa will read ${brings} from ${name} (${host}) over the internet, only when you start an import and only what you choose. It changes nothing there. Get the client's agreement first. ${name} and the client can see that the account was read. This is recorded in the audit log.`,
    initialValue: false,
    danger: true,
  });
  if (!agreed.ok || !agreed.value) return agreed.ok ? ok(null) : agreed;
  const authorised = await confirmAuthorised(opened, deps, proxy);
  if (!authorised.ok || !authorised.value) return authorised.ok ? ok(null) : authorised;
  const source = await askKeySource(deps, id, connector);
  if (!source.ok) return source;
  const typed =
    source.value.from === "keychain"
      ? await deps.prompter.password({ message: `${name} key`, help: keyHelp })
      : null;
  if (typed !== null && !typed.ok) return typed;
  const key =
    typed === null
      ? await connectorKey(opened, { connector, key: source.value }, deps)
      : ApiKey.from(typed.value.trim());
  if (!key.ok) return key;
  const account = await accountOf(key.value);
  if (!account.ok) return account;
  if (typed !== null) {
    const entry = connectorKeyEntryName(id, connector);
    const stored = await deps.keyStore.set(entry, key.value.reveal());
    if (!stored.ok) return stored;
  }
  const payload: ConnectorConnected = {
    connector,
    account: account.value,
    key: source.value,
    authorised: authorisedAsked(opened),
  };
  const recorded = await opened.log.append("assessor", { action: "connector.connected", payload });
  if (!recorded.ok) {
    if (typed !== null) await removeKey(deps.keyStore, id, connector);
    return recorded;
  }
  // A key pasted earlier is not kept beside a variable that replaces it.
  const cleared = typed === null ? await removeKey(deps.keyStore, id, connector) : ok(undefined);
  return cleared.ok ? ok(payload) : cleared;
}

/** Ends a connection: audited first, as every removal is, then its key goes from the keychain. */
export async function disconnect(
  opened: OpenEngagement,
  { keyStore }: Pick<CommandDeps, "keyStore">,
  connector: Connector,
): Promise<Result<void>> {
  const recorded = await opened.log.append("assessor", {
    action: "connector.disconnected",
    payload: { connector },
  });
  return recorded.ok ? removeKey(keyStore, opened.manifest.id, connector) : recorded;
}

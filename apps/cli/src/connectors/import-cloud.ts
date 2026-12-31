import {
  aaError,
  CloudCategory,
  CONNECTOR_INFO,
  err,
  type FieldSpec,
  type FieldValues,
  ok,
  type Result,
} from "@aa/core";
import {
  CLOUD_HOSTS,
  type CloudConnector,
  type CloudRead,
  type CloudReader,
  type CloudScope,
  type CloudScopes,
  connectorProxy,
} from "@aa/llm";
import type { IngestSteps } from "#src/commands/ingest.ts";
import { type CloudChoice, cloudPlan, NOT_READ } from "#src/connectors/cloud-plan.ts";
import { collectDocuments } from "#src/connectors/collect.ts";
import { renderImportText } from "#src/connectors/render.ts";
import { signIn } from "#src/connectors/sign-in.ts";
import { shown } from "#src/output.ts";
import { CANCELLED } from "#src/prompt/prompter.ts";
import { type ActionContext, report, showError } from "#src/tui/action.ts";
import { opened } from "#src/tui/actions/opened.ts";

/** How to make a key that only reads, for each provider. */
const KEY_HELP: Readonly<Record<CloudConnector, string>> = {
  vercel:
    "On Vercel: Account Settings, Tokens. Set the scope to the client's team, not the full account, and an expiry date. Vercel has no read-only tokens, so ask for one made by a member whose role is Viewer. aa makes only the reads it lists.",
  aws: "Ask for an IAM user or role with only the AWS policy SecurityAudit. Paste ID:SECRET, or ID:SECRET:SESSION for a temporary key, or the JSON the aws tool prints. A key of the root user is refused. aa cannot see what else a key may do, so ask the client.",
  "google-cloud":
    "Ask for a service account with only the roles Viewer, Security Reviewer and Private Logs Viewer on the project. Paste its whole JSON key file. Only its address, key id and private key are kept. aa cannot see what else it may do, so ask the client.",
  azure:
    "Ask for an app registration with only the roles Reader and Security Reader on the subscription. Paste TENANT:CLIENT:SECRET, or the JSON that az ad sp create-for-rbac prints. aa cannot see what else it may do, so ask the client.",
};

const SCOPE_WORDS: Readonly<Record<CloudConnector, { which: string; listing: string }>> = {
  vercel: { which: "Which team or project?", listing: "Listing the teams and projects" },
  aws: { which: "Which Region?", listing: "Checking the key" },
  "google-cloud": { which: "Which project?", listing: "Listing the projects" },
  azure: { which: "Which subscription?", listing: "Listing the subscriptions" },
};

const CATEGORY_NAMES: Readonly<Record<CloudCategory, string>> = {
  identity: "Who has access",
  logging: "Logs and log settings",
  network: "Network",
  data: "Data stores and backups",
  compute: "Applications and machines",
  configuration: "Settings and checks",
};

/** How far back logs are read: every provider keeps them for at least 12 weeks, or for less. */
const RANGES = [
  { value: "7", label: "The last 7 days" },
  { value: "30", label: "The last 30 days" },
  { value: "84", label: "The last 12 weeks" },
];
const DEFAULT_DAYS = "30";
const DAYS = "days";

const NO_SCOPES = aaError(
  "USER_ACCESS_REFUSED",
  "The key works, but it can read nothing here. Ask for read access to what is in scope",
);

/** The most that a list offers; past it, one can be typed. */
const MAX_LISTED = 500;
const NOT_ALL =
  "The list is not complete: the provider has more than could be read. If what you need is missing, ask for a key to that alone.";
const NOT_LISTED = aaError("USER_NOT_FOUND", "The key can read nothing with that id");

async function chooseScope(
  { store }: ActionContext,
  connector: CloudConnector,
  { scopes, cut }: CloudScopes,
): Promise<Result<CloudScope>> {
  if (scopes.length === 0) return err(NO_SCOPES);
  const picked = await store.ask({
    kind: "select",
    title: SCOPE_WORDS[connector].which,
    message: `One import is about one of these. You see what will be read before it starts.${cut ? ` ${NOT_ALL}` : ""}`,
    choices: scopes
      .slice(0, MAX_LISTED)
      .map(({ source, label }) => ({ value: source, label: shown(label) })),
    ...(scopes.length > MAX_LISTED && { custom: "Another one, by its id" }),
  });
  if (!picked.ok) return err(CANCELLED);
  const wanted = String(picked.value).trim();
  const scope = scopes.find(
    ({ source }) => source === wanted || source.split("/").at(-1) === wanted,
  );
  return scope === undefined ? err(NOT_LISTED) : ok(scope);
}

/** True for a read that is chosen in the form's `value`: by its own switch, or its category's. */
const isChosen = (read: CloudRead, value: FieldValues) =>
  value[read.ownSwitch ?? read.category] === true;

/**
 * A switch for each category, with everything it reads, one of its own for a log that can hold
 * personal data (decision 0016), off until turned on, and how far back the logs go.
 */
function fieldsFor(reads: readonly CloudRead[], before: FieldValues | undefined): FieldSpec[] {
  const switches = CloudCategory.options.flatMap((category): FieldSpec[] => {
    const own = reads.filter((read) => read.category === category && read.ownSwitch === undefined);
    if (own.length === 0) return [];
    const count = `${own.length} ${own.length === 1 ? "document" : "documents"}`;
    return [
      {
        kind: "toggle",
        name: category,
        label: `${CATEGORY_NAMES[category]} (${count})`,
        items: own.map(({ title }) => title),
        initial: before === undefined || before[category] === true,
      },
    ];
  });
  const personal = reads.flatMap(({ ownSwitch, title }): FieldSpec[] => {
    if (ownSwitch === undefined) return [];
    const hint = "can hold personal data; off unless you turn it on";
    const initial = before?.[ownSwitch] === true;
    return [{ kind: "toggle", name: ownSwitch, label: title, hint, initial }];
  });
  const days = before?.[DAYS];
  return [
    ...switches,
    ...personal,
    {
      kind: "select",
      name: DAYS,
      label: "Logs from",
      choices: RANGES,
      initial: typeof days === "string" ? days : DEFAULT_DAYS,
      hint: "the provider may keep fewer days",
    },
  ];
}

interface Chosen {
  readonly reads: readonly CloudRead[];
  readonly days: number;
}

/** What to read, chosen by category; asked again when nothing is. */
async function chooseReads(
  { store }: ActionContext,
  connector: CloudConnector,
  scope: CloudScope,
  reads: readonly CloudRead[],
  proxy: string | undefined,
): Promise<Result<Chosen>> {
  const through = proxy === undefined ? "" : ` The answers pass through ${proxy}.`;
  const message = `Each line below becomes one text document, with only the settings and log fields it names. Values of secrets and variables are never kept. ${NOT_READ[connector]}${through}`;
  let before: FieldValues | undefined;
  for (;;) {
    const filled = await store.ask({
      kind: "form",
      title: `What to read from ${shown(scope.label)}`,
      message: before === undefined ? message : `Choose at least one. ${message}`,
      fields: fieldsFor(reads, before),
      submitLabel: "Import",
    });
    if (!filled.ok || typeof filled.value !== "object") return err(CANCELLED);
    const { value } = filled;
    const chosen = reads.filter((read) => isChosen(read, value));
    const range = RANGES.find((offered) => offered.value === value[DAYS]);
    if (chosen.length > 0) return ok({ reads: chosen, days: Number(range?.value ?? DEFAULT_DAYS) });
    before = value;
  }
}

/**
 * Imports settings and logs from a cloud provider into the open engagement (#303), in both apps:
 * sign in, pick what it is about, look over what is read, import. Leaving any question ends it with
 * nothing collected.
 */
export async function importFromCloud(
  context: ActionContext,
  connector: CloudConnector,
  steps: Omit<IngestSteps, "signal">,
): Promise<void> {
  const engagement = opened(context);
  const { deps, work } = context;
  const { name } = CONNECTOR_INFO[connector];
  const title = `Import from ${name}`;
  const { shown: host, all } = CLOUD_HOSTS[connector];
  const proxy = connectorProxy(all, deps.env);
  const stop = (error: Parameters<typeof showError>[2]) =>
    error === CANCELLED ? undefined : showError(context, title, error);
  const signedIn = await signIn<CloudReader, CloudScopes>(
    context,
    engagement,
    {
      connector,
      host,
      keyHelp: KEY_HELP[connector],
      listing: SCOPE_WORDS[connector].listing,
      open: (key) => deps.cloud(connector, { key, signal: work.signal }),
      accountOf: (reader) => reader.account(),
      scopesOf: (reader) => reader.scopes(),
    },
    proxy,
  );
  if (!signedIn.ok) return stop(signedIn.error);
  if (signedIn.value === null) return;
  const { account, reader, scopes } = signedIn.value;
  const scope = await chooseScope(context, connector, scopes);
  if (!scope.ok) return stop(scope.error);
  const chosen = await chooseReads(context, connector, scope.value, reader.reads, proxy);
  if (!chosen.ok) return stop(chosen.error);
  work.stage("Reading, checking and encrypting each document");
  const to = deps.clock.now();
  const choice: CloudChoice = {
    connector,
    name,
    account,
    scope: scope.value,
    reads: chosen.value.reads,
    range: { from: to.subtract({ hours: 24 * chosen.value.days }), to },
  };
  const plan = cloudPlan(reader, choice);
  const request = { ...steps, ...plan, signal: work.signal, proxy };
  report(context, title, await collectDocuments(engagement, deps, request), renderImportText);
}

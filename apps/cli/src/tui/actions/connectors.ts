import { CONNECTOR_INFO, CONNECTOR_NOT_READY, Connector, ok, type Result } from "@aa/core";
import { disconnect } from "#src/connectors/connect.ts";
import { importFromGithub } from "#src/connectors/import-github.ts";
import type { OpenEngagement } from "#src/engagement/session.ts";
import { type ActionContext, report, type TuiAction } from "#src/tui/action.ts";
import { embeddingProgress } from "#src/tui/actions/evidence.ts";
import { opened } from "#src/tui/actions/opened.ts";

const GROUP = "Evidence";
const TITLE = "Connections";

const PROVIDERS = Connector.options.map((value) => {
  const { name, brings, ready } = CONNECTOR_INFO[value];
  return { value, label: name, hint: ready ? brings : CONNECTOR_NOT_READY };
});

/** Reads the client's documents straight from a provider (Amendment A8); Esc stops it. */
const importEvidence: TuiAction = {
  id: "import",
  lane: "background",
  title: "Import from a connected service",
  group: GROUP,
  slash: "import",
  keywords: "github vercel aws google cloud azure connect connector repository",
  cancellable: true,
  fields: [
    {
      kind: "select",
      name: "provider",
      label: "Import from",
      choices: PROVIDERS,
      initial: "github",
      hint: "you choose what is read before anything is collected",
    },
  ],
  async run(context, values) {
    const provider = Connector.safeParse(values.provider);
    if (!provider.success || provider.data !== "github") {
      const name = provider.success ? CONNECTOR_INFO[provider.data].name : "That service";
      context.store.append({
        kind: "notice",
        text: `${name}: ${CONNECTOR_NOT_READY.toLowerCase()}. GitHub is.`,
        tone: "info",
      });
      return;
    }
    await importFromGithub(context, {
      onProgress: (done, total) => context.work.progress(done, total),
      embed: true,
      onEmbedProgress: embeddingProgress(context),
    });
  },
};

/** One thing to do about a connection: end it, or keep an import that did not finish. */
interface Step {
  readonly value: string;
  readonly label: string;
  readonly hint: string;
  run(): Promise<Result<string>>;
}

function stepsFor(engagement: OpenEngagement, deps: ActionContext["deps"]): Step[] {
  const { connected, partial } = engagement.log.connectors;
  return [
    ...[...connected.values()].map(({ connector, account }) => {
      const { name } = CONNECTOR_INFO[connector];
      return {
        value: `disconnect-${connector}`,
        label: `Disconnect ${name}`,
        hint: `connected as ${account}; what was imported stays`,
        run: async () => {
          const ended = await disconnect(engagement, deps, connector);
          return ended.ok
            ? ok(
                `Disconnected from ${name}. Its key is no longer kept here. Ask for it to be revoked in ${name} too: it still works until then.`,
              )
            : ended;
        },
      };
    }),
    ...[...partial.values()].map(({ collectionId, source }) => ({
      value: `keep-${collectionId}`,
      label: "Keep an unfinished import as it is",
      hint: `${source}; it is no longer marked partial`.slice(0, 300),
      run: async () => {
        const kept = await engagement.log.append("assessor", {
          action: "connector.partial_accepted",
          payload: { collectionId },
        });
        return kept.ok ? ok(`Kept what was imported from ${source}.`) : kept;
      },
    })),
  ];
}

const connections: TuiAction = {
  id: "connections",
  title: TITLE,
  group: GROUP,
  slash: "connections",
  keywords: "disconnect connector github key revoke partial import",
  fields: [],
  async run(context) {
    const steps = stepsFor(opened(context), context.deps);
    if (steps.length === 0) {
      const none = ok("Nothing is connected to this engagement.");
      report(context, TITLE, none, (text) => text);
      return;
    }
    const picked = await context.store.ask({
      kind: "select",
      title: "What to change",
      choices: steps.map(({ value, label, hint }) => ({ value, label, hint })),
    });
    const step = picked.ok ? steps.find(({ value }) => value === picked.value) : undefined;
    if (step !== undefined) report(context, TITLE, await step.run(), (text) => text);
  },
};

export const CONNECTOR_ACTIONS: readonly TuiAction[] = [importEvidence, connections];

import { map } from "@aa/core";
import type { ShellStore, ShellView } from "@aa/ui";
import type { CommandDeps } from "#src/program.ts";
import type { Work } from "#src/tui/action.ts";
import { tuiPrompter } from "#src/tui/prompter.ts";
import { stagedPort } from "#src/tui/work.ts";

/** The prefix and line end of a CLI warning, which a notice shows without. */
const WARNING_PREFIX = "aa: warning: ";

/** A warning line as a notice reads it: no `aa: warning:` prefix and no trailing newline. */
export const warningText = (line: string): string => {
  const trimmed = line.trimEnd();
  return trimmed.startsWith(WARNING_PREFIX) ? trimmed.slice(WARNING_PREFIX.length) : trimmed;
};

/**
 * The command dependencies inside the app: every prompt is a dialog, every warning a notice
 * (stderr would tear the screen), and the review screen is drawn in place of the conversation.
 */
export function appDeps(
  base: CommandDeps,
  store: ShellStore,
  showView: (view: ShellView) => Promise<void>,
): CommandDeps {
  return {
    ...base,
    prompter: tuiPrompter(store),
    warn: (line) => void store.append({ kind: "notice", text: warningText(line), tone: "warning" }),
    reviewTerminal: {
      interactive: true,
      show: ({ onQuit: _ignored, ...props }) => showView({ kind: "review", props }),
    },
  };
}

/** The dependencies for one piece of work: each chat call shows as a stage of it, and its stop cancels them. */
export const stagedDeps = (deps: CommandDeps, work: Work): CommandDeps => ({
  ...deps,
  signal: work.signal,
  chatModel: async (engagement, clientDeps) =>
    map(await deps.chatModel(engagement, clientDeps), (client) => ({
      ...client,
      port: stagedPort(client.port, client.endpoint.model, work),
    })),
});

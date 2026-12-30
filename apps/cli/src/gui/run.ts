import { aaError } from "@aa/core";
import { releasesIn } from "#src/controls/releases.ts";
import { type Emit, errorEvent, parseRequest, readLines, requestIdOf } from "#src/gui/channel.ts";
import { GUI_HANDLERS } from "#src/gui/handlers.ts";
import { createGuiSidecar } from "#src/gui/session.ts";
import type { CommandDeps } from "#src/program.ts";
import { TUI_ACTIONS } from "#src/tui/actions/index.ts";
import { VERSION } from "#src/version.ts";

export interface GuiRun {
  readonly dataRoot: string;
  readonly idleMinutes: number;
  readonly input: ReadableStream<Uint8Array>;
  readonly emit: Emit;
}

const STOPPED = aaError("INTERNAL_UNEXPECTED", "The request stopped on an unexpected error");

/**
 * Runs the desktop sidecar until the app shuts it down or its stdin closes; either way the
 * engagement is locked first (audited). Every line in is a request, every line out an event.
 */
export async function runGui(deps: CommandDeps, run: GuiRun): Promise<void> {
  const { emit } = run;
  let exited: () => void = () => undefined;
  const ended = new Promise<void>((resolve) => {
    exited = resolve;
  });
  const sidecar = createGuiSidecar(
    {
      deps,
      dataRoot: run.dataRoot,
      idleMinutes: run.idleMinutes,
      actions: TUI_ACTIONS,
      emit,
      onExit: () => exited(),
    },
    GUI_HANDLERS,
  );
  emit({
    event: "ready",
    version: VERSION,
    dataRoot: run.dataRoot,
    idleMinutes: run.idleMinutes,
    ismReleases: [...releasesIn(deps)],
  });
  for await (const line of readLines(run.input)) {
    const request = parseRequest(line);
    if (!request.ok) {
      emit(errorEvent(request.error, requestIdOf(line)));
      continue;
    }
    // Not awaited: an answer to a prompt or a Stop must be read while work runs.
    void sidecar.handle(request.value).catch(() => emit(errorEvent(STOPPED, request.value.id)));
  }
  sidecar.inputClosed();
  await ended;
}

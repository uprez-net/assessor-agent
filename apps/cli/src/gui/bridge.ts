import type { GuiPrompt } from "@aa/core";
import type { Busy, Dialog, DialogAnswer, Entry, ShellState, ShellStore } from "@aa/ui";
import type { Emit } from "#src/gui/channel.ts";

/**
 * The shell store as the desktop app sees it (P14-T2). The sidecar drives the same store the
 * terminal app draws (`packages/ui` shell), so every dialog, stage and block of output the
 * existing flows produce reaches the app as an event: a dialog becomes `prompt`, the work in hand
 * `work`, `stage`, `progress` and `workEnded`, and the conversation's blocks `output` and
 * `notice`. Answers to masked prompts go back to the flow and are never kept or echoed.
 */

/** A dialog as the app draws it. Its `validate` stays in the sidecar, which checks each answer. */
export function promptOf(dialog: Dialog, error?: string): GuiPrompt {
  const base = { promptId: dialog.id, title: dialog.title, ...(error !== undefined && { error }) };
  const message = dialog.message === undefined ? {} : { message: dialog.message };
  switch (dialog.kind) {
    case "text":
      return {
        ...base,
        ...message,
        kind: dialog.mask === true ? "password" : "text",
        ...(dialog.mask !== true && dialog.initial !== undefined && { initial: dialog.initial }),
        ...(dialog.placeholder !== undefined && { placeholder: dialog.placeholder }),
      };
    case "select":
      return {
        ...base,
        ...message,
        kind: "select",
        choices: [...dialog.choices],
        ...(dialog.initial !== undefined && { initial: dialog.initial }),
        ...(dialog.custom !== undefined && { custom: dialog.custom }),
      };
    case "confirm":
      return {
        ...base,
        message: dialog.message,
        kind: "confirm",
        ...(dialog.initial !== undefined && { initial: dialog.initial }),
        ...(dialog.danger === true && { danger: true }),
      };
    case "form":
      return {
        ...base,
        ...message,
        kind: "form",
        fields: [...dialog.fields],
        ...(dialog.submitLabel !== undefined && { submitLabel: dialog.submitLabel }),
      };
  }
}

/**
 * Why an answer to `dialog` is refused before it reaches the flow: a text dialog's own check, or
 * an answer of the wrong kind. Undefined when it is accepted.
 */
export function answerProblem(dialog: Dialog, answer: DialogAnswer): string | undefined {
  if (!answer.ok) return undefined;
  const { value } = answer;
  switch (dialog.kind) {
    case "text":
      if (typeof value !== "string") return "Type an answer";
      return dialog.validate?.(value);
    case "select":
      if (typeof value !== "string") return "Choose one of the choices";
      if (dialog.custom !== undefined) return undefined;
      return dialog.choices.some((choice) => choice.value === value)
        ? undefined
        : "Choose one of the choices";
    case "confirm":
      return typeof value === "boolean" ? undefined : "Answer yes or no";
    case "form":
      return typeof value === "object" ? undefined : "Fill in the form";
  }
}

function entryEvent(entry: Entry, emit: Emit): void {
  if (entry.kind === "output") {
    emit({ event: "output", title: entry.title, text: entry.text, tone: entry.tone });
  } else if (entry.kind === "notice") {
    emit({ event: "notice", text: entry.text, tone: entry.tone });
  } else if (entry.kind === "answer") {
    emit({ event: "output", title: "Answer", text: entry.text, tone: "plain" });
  }
}

/** What changed in the work in hand, as events. */
function busyEvents(before: Busy | null, after: Busy | null, emit: Emit): void {
  if (before === after) return;
  if (after === null) {
    const failed = before?.steps.some((step) => step.state === "failed") === true;
    emit({ event: "workEnded", failed });
    return;
  }
  if (before === null) emit({ event: "work", title: after.title, cancellable: after.cancellable });
  const active = after.steps.findLast((step) => step.state === "active");
  const wasActive = before?.steps.findLast((step) => step.state === "active");
  if (
    active !== undefined &&
    (active !== wasActive || before?.steps.length !== after.steps.length)
  ) {
    emit({ event: "stage", label: active.label });
  }
  const progress = after.progress;
  if (progress !== undefined && progress !== before?.progress) {
    emit({ event: "progress", done: progress.done, total: progress.total });
  }
}

/** Sends every change of `store` to `emit` from now on; returns the function that stops it. */
export function bridgeStore(store: ShellStore, emit: Emit): () => void {
  let last: ShellState = store.get();
  let lastEntry = last.entries.at(-1)?.id ?? 0;
  return store.subscribe(() => {
    const now = store.get();
    for (const entry of now.entries) {
      if (entry.id > lastEntry) entryEvent(entry, emit);
    }
    lastEntry = Math.max(lastEntry, now.entries.at(-1)?.id ?? 0);
    if (now.dialog !== last.dialog) {
      if (last.dialog !== null) emit({ event: "promptClosed", promptId: last.dialog.id });
      if (now.dialog !== null) emit({ event: "prompt", prompt: promptOf(now.dialog) });
    }
    busyEvents(last.busy, now.busy, emit);
    last = now;
  });
}

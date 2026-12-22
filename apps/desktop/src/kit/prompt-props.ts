import type { GuiPrompt, GuiPromptAnswer } from "@aa/core";

/** A question the sidecar asks, and where its answer goes. */
export interface PromptDialogProps {
  readonly prompt: GuiPrompt;
  readonly onAnswer: (answer: GuiPromptAnswer) => void;
}

/** A question drawn in a page instead of a dialog (#260): its own label and button words. */
export interface PromptFormProps extends PromptDialogProps {
  /** The field's label; "Answer" in a dialog, whose title asks the question. */
  readonly label?: string | undefined;
  readonly submitLabel?: string | undefined;
  readonly cancelLabel?: string | undefined;
}

/** The answer of Esc or Cancel. */
export const cancel: GuiPromptAnswer = { ok: false };

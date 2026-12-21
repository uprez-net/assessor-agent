import {
  type AaError,
  aaError,
  type ReviewDecisionRequest,
  type ReviewDetailsRequest,
} from "@aa/core";
import type { ReviewScreenProps } from "@aa/ui";
import type { ReviewTerminal } from "#src/review/run.ts";

/** What the desktop review screen sends back, and what the sidecar does with it. */
export interface GuiReview extends ReviewTerminal {
  /** True while the review screen is open. */
  open(): boolean;
  decide(request: ReviewDecisionRequest): Promise<unknown>;
  details(request: ReviewDetailsRequest): Promise<unknown>;
  activity(): void;
  close(): void;
}

export const NO_REVIEW = aaError("USER_CONFLICT", "The review screen is not open");

/** Where the review screen's queue goes, and its decisions' outcomes. */
export interface ReviewSinks {
  opened(title: string, items: readonly unknown[]): void;
  closed(): void;
  recorded(kind: "decision" | "details", value: unknown): void;
  refused(error: AaError): void;
}

/** A value as JSON carries it: what `--json` would print for it. */
const asJson = (value: unknown): unknown => JSON.parse(JSON.stringify(value));

/**
 * `aa review`'s screen in the desktop app (P14-T11). `runReview` loads the queue and hands the
 * screen its props, as it does for the Ink screen; this sends the queue to the app, then records
 * each accept, edit, reject and details form through the same handlers (`recordDecision`,
 * `recordControlDetails`), so the records are `aa review`'s own. The model never decides: only
 * these requests, sent by the assessor's own action, record an outcome (P4).
 */
export function guiReview(sinks: ReviewSinks): GuiReview {
  let props: ReviewScreenProps | null = null;
  let done: (() => void) | null = null;

  const end = () => {
    if (props === null) return;
    props = null;
    const resolve = done;
    done = null;
    sinks.closed();
    resolve?.();
  };

  return {
    interactive: true,
    show(screen) {
      props = screen;
      sinks.opened(screen.title, asJson(screen.items) as unknown[]);
      return new Promise<void>((resolve) => {
        done = resolve;
        screen.locked?.addEventListener("abort", end, { once: true });
      });
    },
    open: () => props !== null,
    async decide(request) {
      if (props === null) return sinks.refused(NO_REVIEW);
      const recorded = await props.onDecide(request);
      if (recorded.ok) sinks.recorded("decision", asJson(recorded.value));
      else sinks.refused(recorded.error);
    },
    async details(request) {
      if (props === null) return sinks.refused(NO_REVIEW);
      const recorded = await props.onDetails(request);
      if (recorded.ok) sinks.recorded("details", asJson(recorded.value));
      else sinks.refused(recorded.error);
    },
    activity: () => props?.onActivity?.(),
    close: end,
  };
}

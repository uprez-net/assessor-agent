import {
  aaError,
  err,
  ok,
  type Result,
  type ReviewDecisionRequest,
  type ReviewDetailsRequest,
} from "@aa/core";
import type { ReviewScreenProps } from "@aa/ui";
import type { ReviewTerminal } from "#src/review/run.ts";

/** What the desktop review screen sends back, and what the sidecar does with it. */
export interface GuiReview extends ReviewTerminal {
  /** True while the review screen is open. */
  open(): boolean;
  /** The recorded decision as `--json` prints it, or why it was refused. */
  decide(request: ReviewDecisionRequest): Promise<Result<unknown>>;
  /** The recorded details as `--json` prints them, or why they were refused. */
  details(request: ReviewDetailsRequest): Promise<Result<unknown>>;
  activity(): void;
  close(): void;
}

export const NO_REVIEW = aaError("USER_CONFLICT", "The review screen is not open");

/** Where the review screen's queue goes when it opens and closes. */
export interface ReviewSinks {
  opened(title: string, items: readonly unknown[]): void;
  closed(): void;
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
      if (props === null) return err(NO_REVIEW);
      const recorded = await props.onDecide(request);
      return recorded.ok ? ok(asJson(recorded.value)) : recorded;
    },
    async details(request) {
      if (props === null) return err(NO_REVIEW);
      const recorded = await props.onDetails(request);
      return recorded.ok ? ok(asJson(recorded.value)) : recorded;
    },
    activity: () => props?.onActivity?.(),
    close: end,
  };
}

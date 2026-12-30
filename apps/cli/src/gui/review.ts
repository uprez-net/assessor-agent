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
  /** True once the engagement is to lock: a review still loading then never opens. */
  locking(): boolean;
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
  /** The decisions and details being recorded: the screen has not ended until they have. */
  const recording = new Set<Promise<unknown>>();

  const end = () => {
    if (props === null) return;
    props = null;
    const resolve = done;
    done = null;
    sinks.closed();
    void Promise.allSettled(recording).then(() => resolve?.());
  };

  async function record<T>(write: Promise<Result<T>>): Promise<Result<unknown>> {
    recording.add(write);
    try {
      const recorded = await write;
      return recorded.ok ? ok(asJson(recorded.value)) : recorded;
    } finally {
      recording.delete(write);
    }
  }

  return {
    interactive: true,
    show(screen) {
      if (sinks.locking()) return Promise.resolve();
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
      return record(props.onDecide(request));
    },
    async details(request) {
      if (props === null) return err(NO_REVIEW);
      return record(props.onDetails(request));
    },
    activity: () => props?.onActivity?.(),
    close: end,
  };
}

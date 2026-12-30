import { AssessorName, aaError, err, map, ok, type Result } from "@aa/core";
import { recordDecision } from "@aa/memory";
import type { ReviewScreenProps } from "@aa/ui";
import { startIdleTimer } from "#src/engagement/idle.ts";
import { closeEngagement, type OpenEngagement } from "#src/engagement/session.ts";
import { contextOf } from "#src/memory/run.ts";
import type { CommandDeps } from "#src/program.ts";
import { recordControlDetails } from "#src/review/details.ts";
import { reviewItems } from "#src/review/load.ts";
import { shouldUseColor } from "#src/terminal.ts";

/** Where the review screen is drawn; tests script the assessor's actions. */
export interface ReviewTerminal {
  /** True when stdin and stdout are both terminals: the screen needs keys and a screen. */
  readonly interactive: boolean;
  /** Shows the screen until the assessor quits. */
  show(props: ReviewScreenProps): Promise<void>;
}

/** What `aa review` reports when the assessor quits. */
export interface ReviewSummary {
  readonly engagementId: string;
  readonly controls: number;
  readonly decisions: number;
  /** Minutes without a key after which the idle lock closed the screen; null if it did not. */
  readonly idleLockedAfter: number | null;
}

export const NEEDS_TERMINAL = aaError(
  "USER_INVALID_ARGUMENT",
  "aa review is interactive and needs a terminal for input and output; it has no --json output. Use aa map --json to read the proposals",
);

const BAD_NAME = aaError(
  "USER_INVALID_ARGUMENT",
  "Give the assessor's name on one line, up to 200 characters",
);

/** The assessor's name, checked as a decision stores it. */
export const assessorName = (name: string): Result<string> => {
  const parsed = AssessorName.safeParse(name);
  return parsed.success ? ok(parsed.data) : err(BAD_NAME);
};

/**
 * `aa review` on an open engagement: loads the queue, shows the screen, and records each
 * accept, edit and reject as the assessor's decision and a memory item (FR-30, FR-31), and each
 * details form as the control's details (#172, #173), audited as the assessor's. After `idleMinutes` with no key the idle lock (P6-T4) records
 * `engagement.locked` with reason `idle`, drops the keys and closes the screen; the decisions
 * already recorded stay.
 */
export async function runReview(
  opened: OpenEngagement,
  deps: CommandDeps,
  review: {
    readonly assessor: string;
    readonly idleMinutes: number;
    /** Whether work runs beside the review, which the idle lock waits for (#302). */
    readonly othersRunning?: () => boolean;
  },
): Promise<Result<ReviewSummary>> {
  const items = await reviewItems(opened, deps);
  if (!items.ok) return items;
  const context = contextOf(opened, deps.clock);
  const inScope = new Set<string>(items.value.map((item) => item.control.ismId));
  const who = { assessor: review.assessor, clock: deps.clock, inScope };
  let decisions = 0;
  const locked = new AbortController();
  let idleLock: Promise<unknown> = Promise.resolve();
  const armIdle = () => startIdleTimer(review.idleMinutes, onIdle, deps.timer);
  const onIdle = () => {
    if (review.othersRunning?.() === true) idle = armIdle();
    else idleLock = closeEngagement(opened, "idle").finally(() => locked.abort());
  };
  let idle = armIdle();
  const { reviewTerminal: terminal } = deps;
  await terminal.show({
    title: opened.store.engagementId,
    items: items.value,
    color: shouldUseColor(deps.env, terminal.interactive),
    onActivity: () => idle.touch(),
    locked: locked.signal,
    onDecide: async (request) => {
      idle.touch();
      const recorded = await recordDecision(context, { ...request, assessor: review.assessor });
      if (recorded.ok) decisions += 1;
      return map(recorded, (value) => value.decision);
    },
    onDetails: async (request) => {
      idle.touch();
      return recordControlDetails(opened, request, who);
    },
  });
  idle.stop();
  await idleLock;
  return ok({
    engagementId: opened.store.engagementId,
    controls: items.value.length,
    decisions,
    idleLockedAfter: locked.signal.aborted ? review.idleMinutes : null,
  });
}

export function renderReviewText({ decisions, controls, idleLockedAfter }: ReviewSummary): string {
  const recorded = `Recorded ${decisions} decision${decisions === 1 ? "" : "s"} on ${controls} controls in scope.\n`;
  if (idleLockedAfter === null) return recorded;
  return `${recorded}The engagement locked after ${idleLockedAfter} minutes without a key; run aa review again to go on.\n`;
}

import { z } from "zod";
import { ModelProvider } from "#src/constants.ts";
import { EngagementId, EvidenceFileId, ProposalId } from "#src/ids.ts";
import { AssessmentOutcome, DecisionAction } from "#src/schemas/assessment.ts";
import { ControlDetails } from "#src/schemas/control-details.ts";
import { EVIDENCE_PATH_MAX, EVIDENCE_PATHS_MAX } from "#src/schemas/evidence-path.ts";
import { ActionId, FieldValue, FieldValues } from "#src/schemas/gui-actions.ts";
import { Classification, IsmId, IsmVersion } from "#src/schemas/ism.ts";
import { PlainDate } from "#src/schemas/records.ts";

/**
 * The requests of the desktop sidecar's channel (`aa __gui`, P14-T2): one JSON object per line on
 * its stdin, from the desktop app. Every request carries the app's own number, which the
 * sidecar's events for it repeat as `requestId`. Defined once here (P7); the sidecar parses each
 * line with `GuiRequest` and refuses anything else with exit code 1 semantics.
 */

/** The longest line the channel takes, in UTF-16 code units: far above any request. */
export const GUI_MAX_LINE = 1_048_576;

/** The app's number for a request, repeated by the events it causes. */
export const GuiRequestId = z.int().nonnegative().max(2_147_483_647);
export type GuiRequestId = z.infer<typeof GuiRequestId>;

/** Minutes without input before the idle lock fires: 1 to a day, as `AA_IDLE_LOCK_MINUTES`. */
export const IdleMinutes = z.int().min(1).max(1_440);
export type IdleMinutes = z.infer<typeof IdleMinutes>;

/**
 * A passphrase, recovery code or API key typed in the app: sent once in the request that needs
 * it, never echoed in an event or a log, and dropped by the sidecar once used.
 */
export const GuiSecret = z.string().min(1).max(1_024);

/** How the app asks to unlock: the keychain (else the passphrase), the passphrase, or the recovery code. */
export const GuiUnlockMethod = z.enum(["keychain", "passphrase", "recovery"]);
export type GuiUnlockMethod = z.infer<typeof GuiUnlockMethod>;

/** Every `aa init` option, from the desktop app's new engagement wizard (P14-T6). */
export const GuiInitOptions = z.strictObject({
  name: z.string().min(1).max(200),
  class: Classification,
  ism: IsmVersion.optional(),
  endpoint: z.string().max(2_048).optional(),
  insecureLan: z.boolean().optional(),
  provider: ModelProvider.optional(),
  model: z.string().max(200).optional(),
  baseUrl: z.string().max(2_048).optional(),
  keyEnv: z.string().max(200).optional(),
  allowHosted: z.boolean().optional(),
  recovery: z.boolean(),
});
export type GuiInitOptions = z.infer<typeof GuiInitOptions>;

/** The assessor's answer to a prompt: its value, or a cancel (Esc or Cancel). */
export const GuiPromptAnswer = z.discriminatedUnion("ok", [
  z.strictObject({ ok: z.literal(true), value: z.union([FieldValue, FieldValues]) }),
  z.strictObject({ ok: z.literal(false) }),
]);
export type GuiPromptAnswer = z.infer<typeof GuiPromptAnswer>;

/** An accept, edit or reject on the review screen; the sidecar adds who decided (P4). */
export const ReviewDecisionRequest = z.strictObject({
  ismId: IsmId,
  proposalId: ProposalId.optional(),
  action: DecisionAction,
  outcome: AssessmentOutcome.optional(),
  reason: z.string().max(10_000).optional(),
});
export type ReviewDecisionRequest = z.infer<typeof ReviewDecisionRequest>;

const { id: _id, assessor: _assessor, at: _at, ...detailsFields } = ControlDetails.shape;

/** The details the assessor set on one control; the sidecar adds the id, who and when. */
export const ReviewDetailsRequest = z.strictObject(detailsFields);
export type ReviewDetailsRequest = z.infer<typeof ReviewDetailsRequest>;

const request = <K extends string, S extends z.ZodRawShape>(kind: K, shape: S) =>
  z.strictObject({ id: GuiRequestId, request: z.literal(kind), ...shape });

export const GuiRequest = z.discriminatedUnion("request", [
  request("listEngagements", {}),
  request("unlock", {
    engagementId: EngagementId,
    method: GuiUnlockMethod,
    secret: GuiSecret.optional(),
  }),
  /** Locks the engagement; `switching` when the assessor is moving to another one. */
  request("lock", { switching: z.boolean().optional() }),
  request("createEngagement", {
    options: GuiInitOptions,
    passphrase: GuiSecret,
    apiKey: GuiSecret.optional(),
  }),
  request("destroyEngagement", {
    engagementId: EngagementId,
    /** What the assessor typed to confirm: the engagement's name or its id. */
    typed: z.string().max(300),
    recovery: z.boolean(),
    secret: GuiSecret.optional(),
    publicKey: z.string().max(200).optional(),
  }),
  request("listActions", {}),
  request("runAction", { actionId: ActionId, fields: FieldValues }),
  request("cancel", {}),
  request("answerPrompt", { promptId: z.int().positive(), answer: GuiPromptAnswer }),
  request("ask", { question: z.string().max(100_000), asOf: PlainDate.optional() }),
  /** Clear conversation: the follow-up turns kept for the open engagement are dropped too. */
  request("clearConversation", {}),
  request("review.decide", { decision: ReviewDecisionRequest }),
  request("review.details", { details: ReviewDetailsRequest }),
  request("review.close", {}),
  request("evidence.list", {}),
  request("evidence.detail", { fileId: EvidenceFileId }),
  /** What each queued path is (#257), read-only and needing no engagement: nothing is opened. */
  request("evidence.check", {
    paths: z.array(z.string().min(1).max(EVIDENCE_PATH_MAX)).min(1).max(EVIDENCE_PATHS_MAX),
  }),
  /** Asks GitHub for newer releases (decision 0014); installing one is the `update` action. */
  request("update.check", {}),
  request("setIdleMinutes", { minutes: IdleMinutes }),
  request("setAssessor", { name: z.string().max(200) }),
  /** Any key or click in the app: the idle lock's wait starts again. */
  request("activity", {}),
  request("shutdown", {}),
]);
export type GuiRequest = z.infer<typeof GuiRequest>;
export type GuiRequestKind = GuiRequest["request"];

/**
 * Requests the sidecar takes while work runs: they answer, stop or steer the work in hand rather
 * than start their own, or, as `update.check`, touch no engagement. Every other request waits for no one: it is refused while work runs.
 */
export const GUI_CONTROL_REQUESTS: ReadonlySet<GuiRequestKind> = new Set([
  "cancel",
  "answerPrompt",
  "review.decide",
  "review.details",
  "review.close",
  "activity",
  "clearConversation",
  "update.check",
  "setIdleMinutes",
  "setAssessor",
  "lock",
  "shutdown",
]);

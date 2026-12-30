import { z } from "zod";
import { AaErrorCode } from "#src/errors.ts";
import { EngagementId, EvidenceFileId } from "#src/ids.ts";
import { UnlockMethod } from "#src/schemas/audit.ts";
import { EVIDENCE_PATHS_MAX, EvidencePathCheck } from "#src/schemas/evidence-path.ts";
import {
  ActionId,
  FieldChoice,
  FieldSpec,
  GuiActionSpec,
  GuiJob,
} from "#src/schemas/gui-actions.ts";
import { GuiRequestId } from "#src/schemas/gui-requests.ts";
import { Classification, IsmVersion } from "#src/schemas/ism.ts";
import { InjectionFlag } from "#src/schemas/proposal.ts";
import { Count, IsoInstant } from "#src/schemas/records.ts";
import { UpdateReport } from "#src/schemas/update.ts";

/**
 * The events of the desktop sidecar's channel (`aa __gui`, P14-T2): one JSON object per line on
 * its stdout. Text in them was made safe for display by the sidecar, as the CLI does for a
 * terminal. No event ever carries a passphrase, an API key or a data key; the one secret that
 * goes the other way is the recovery code of a new engagement, inside `init`'s result, shown once.
 * Jobs run side by side (#302): `requestId` on work, its stages and progress, its prompts, output
 * and notices names the request whose job they belong to.
 */

/** How a line reads: plain, or marked for its meaning (never by colour alone). */
export const GuiTone = z.enum(["plain", "accent", "info", "success", "warning", "error", "muted"]);
export type GuiTone = z.infer<typeof GuiTone>;

const text = z.string().max(1_000_000);
const shortText = z.string().max(2_000);

/**
 * Why the engagement locked: the assessor, the idle lock, a switch to another, a destroy to
 * confirm in the app's own dialog, or the app closing.
 */
export const GuiLockReason = z.enum(["user", "idle", "switch", "destroy", "exit"]);
export type GuiLockReason = z.infer<typeof GuiLockReason>;

/** A question the work in hand asks the assessor, drawn as a dialog by the app. */
export const GuiPrompt = z.strictObject({
  promptId: z.int().positive(),
  kind: z.enum(["text", "password", "select", "confirm", "form"]),
  title: shortText,
  message: text.optional(),
  /** The answer filled in to start with. */
  initial: z.union([shortText, z.boolean()]).optional(),
  placeholder: shortText.optional(),
  choices: z.array(FieldChoice).max(2_000).optional(),
  /** A label for an extra choice that lets the assessor type a value of their own. */
  custom: shortText.optional(),
  /** The answer sends data away or cannot be undone: drawn in the warning colour with the act named. */
  danger: z.boolean().optional(),
  fields: z.array(FieldSpec).max(40).optional(),
  submitLabel: shortText.optional(),
  /** Why the last answer was refused; the same prompt is asked again. */
  error: shortText.optional(),
});
export type GuiPrompt = z.infer<typeof GuiPrompt>;

/** An engagement as the home list shows it: plaintext facts only, never its encrypted name. */
export const GuiEngagementEntry = z.strictObject({
  id: EngagementId,
  classification: Classification.optional(),
  ismVersion: IsmVersion.optional(),
  createdAt: IsoInstant.optional(),
  /** False when its engagement.toml cannot be read; a destroy left unfinished shows here. */
  readable: z.boolean(),
});
export type GuiEngagementEntry = z.infer<typeof GuiEngagementEntry>;

/** One fact of the header bar, such as the chat model in use. */
export const GuiHeaderSegment = z.strictObject({
  label: shortText,
  value: shortText,
  tone: GuiTone.optional(),
});

/** One stored evidence file, as the Evidence library lists it (P14-T8), decrypted in the sidecar. */
export const EvidenceLibraryItem = z.strictObject({
  id: EvidenceFileId,
  /** The file's name as ingested (the folder's name, then the path inside it), display-safe. */
  name: shortText,
  mediaType: shortText,
  sizeBytes: Count,
  label: Classification,
  suppliedBy: shortText.optional(),
  ingestedAt: IsoInstant,
  parseStatus: z.enum(["pending", "parsed", "failed", "needs_ocr"]),
  parseFailure: shortText.optional(),
  chunks: Count,
  /** It came from an import that did not finish (Amendment A8). */
  partial: z.literal(true).optional(),
});
export type EvidenceLibraryItem = z.infer<typeof EvidenceLibraryItem>;

/** One chunk of a stored file, with any possible prompt injection the guards flag (FR-15). */
export const EvidenceChunkView = z.strictObject({
  entryPath: shortText.optional(),
  text,
  flags: z.array(InjectionFlag).max(1_000),
});
export type EvidenceChunkView = z.infer<typeof EvidenceChunkView>;

const event = <K extends string, S extends z.ZodRawShape>(kind: K, shape: S) =>
  z.strictObject({ event: z.literal(kind), requestId: GuiRequestId.optional(), ...shape });

export const GuiEvent = z.discriminatedUnion("event", [
  /** The first line: the sidecar is listening. The app checks the versions match. */
  event("ready", {
    version: shortText,
    dataRoot: text,
    idleMinutes: z.int().min(1).max(1_440),
    /** The ISM releases the engine bundles, oldest first (#304). */
    ismReleases: z.array(IsmVersion).max(1_000),
  }),
  /** A request has ended; its results came before. */
  event("done", {}),
  /** A request was refused or failed: the CLI's code, exit code and fixed message. */
  event("error", {
    code: AaErrorCode,
    exitCode: z.union([z.literal(1), z.literal(2), z.literal(3)]),
    message: shortText,
  }),
  event("engagements", { items: z.array(GuiEngagementEntry).max(10_000) }),
  event("actions", { items: z.array(GuiActionSpec).max(500) }),
  event("header", {
    engagement: z
      .strictObject({
        id: EngagementId,
        name: shortText,
        classification: Classification,
        ismVersion: IsmVersion,
      })
      .nullable(),
    segments: z.array(GuiHeaderSegment).max(20),
  }),
  event("unlocked", { engagementId: EngagementId, name: shortText, via: UnlockMethod }),
  event("locked", { reason: GuiLockReason }),
  /** How long until the idle lock fires; sent when its wait starts again. */
  event("idleTick", { secondsLeft: Count }),
  event("prompt", { prompt: GuiPrompt }),
  event("promptClosed", { promptId: z.int().positive() }),
  /**
   * Work started: a title, whether Stop ends it after the step in hand, and what it may run
   * beside (alone when not said).
   */
  event("work", { title: shortText, cancellable: z.boolean(), job: GuiJob.optional() }),
  event("stage", { label: shortText }),
  event("progress", { done: Count, total: Count }),
  event("stopping", { message: shortText }),
  event("workEnded", { failed: z.boolean() }),
  /** A block of the CLI's text output, as the terminal app shows it. */
  event("output", { title: shortText, text, tone: GuiTone }),
  event("notice", { text, tone: GuiTone }),
  /** A command's result: the same object `aa <command> --json` prints. */
  event("result", { actionId: ActionId, title: shortText, data: z.unknown() }),
  /** The review screen opened: its queue, as `aa review` loads it (P5-T5). */
  event("review", { title: shortText, items: z.array(z.unknown()).max(100_000) }),
  event("reviewClosed", {}),
  event("evidence", { items: z.array(EvidenceLibraryItem).max(1_000_000) }),
  /** The queued paths checked (#257): only what each is, never its contents. */
  event("evidenceChecks", { items: z.array(EvidencePathCheck).max(EVIDENCE_PATHS_MAX) }),
  /** What `update.check` found, as `aa update --check --json` prints it. */
  event("update", { report: UpdateReport }),
  event("evidenceDetail", {
    file: EvidenceLibraryItem,
    chunks: z.array(EvidenceChunkView).max(1_000_000),
  }),
]);
export type GuiEvent = z.infer<typeof GuiEvent>;
export type GuiEventKind = GuiEvent["event"];
/** One event before it is framed, by kind. */
export type GuiEventOf<K extends GuiEventKind> = Extract<GuiEvent, { event: K }>;

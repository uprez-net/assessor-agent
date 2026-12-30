import { z } from "zod";

/**
 * The actions of the interactive front ends: the terminal app (`aa tui`, P12) and the desktop
 * app (P14). One definition: `packages/ui` draws these in the terminal, the desktop app draws
 * them in its webview, and the desktop sidecar (`aa __gui`) sends them over its channel.
 */

/** The longest label, hint or title a front end draws. */
const LABEL_MAX = 300;
/** The most choices a field or dialog offers: every ISM release or model a server lists. */
const CHOICES_MAX = 2_000;
/** The longest text a field holds, typed or filled in again. */
const TEXT_MAX = 100_000;
/** The most fields one form holds (rule settings has the most, eleven). */
const FIELDS_MAX = 40;
/** The most things one switch stands for. */
const ITEMS_MAX = 1_000;

const label = z.string().max(LABEL_MAX);

/** One choice of a select dialog or field. */
export const FieldChoice = z
  .strictObject({
    value: z.string().max(LABEL_MAX),
    label,
    /** A second, dimmer line of detail, such as "hosted" or "the current choice". */
    hint: label.optional(),
    /** Short tags drawn beside the label, such as a model's kind or "loaded" (#265). */
    badges: z.array(z.string().min(1).max(40)).max(4).readonly().optional(),
  })
  .readonly();
export type FieldChoice = z.infer<typeof FieldChoice>;

/** The name of a form field: the key of its value in `FieldValues`. */
const FieldName = z.string().regex(/^[A-Za-z][A-Za-z0-9]{0,63}$/);

const fieldBase = {
  name: FieldName,
  label,
  hint: label.optional(),
};

/** One field of a form: typed text, a choice, or an on and off switch. */
export const FieldSpec = z.discriminatedUnion("kind", [
  z
    .strictObject({
      kind: z.literal("text"),
      ...fieldBase,
      required: z.boolean().optional(),
      placeholder: label.optional(),
      initial: z.string().max(TEXT_MAX).optional(),
    })
    .readonly(),
  z
    .strictObject({
      kind: z.literal("select"),
      ...fieldBase,
      choices: z.array(FieldChoice).max(CHOICES_MAX).readonly(),
      initial: z.string().max(LABEL_MAX).optional(),
    })
    .readonly(),
  z
    .strictObject({
      kind: z.literal("toggle"),
      ...fieldBase,
      initial: z.boolean().optional(),
      /** Everything the switch stands for, such as the files of a folder: always shown in full. */
      items: z.array(z.string().max(TEXT_MAX)).max(ITEMS_MAX).readonly().optional(),
    })
    .readonly(),
]);
export type FieldSpec = z.infer<typeof FieldSpec>;

/** One field's value: text, or a switch's state. */
export const FieldValue = z.union([z.string().max(TEXT_MAX), z.boolean()]);
export type FieldValue = z.infer<typeof FieldValue>;

/** A filled form, by field name. */
export const FieldValues = z.record(FieldName, FieldValue).readonly();
export type FieldValues = z.infer<typeof FieldValues>;

/** An action's id, such as `rfi-add`. */
export const ActionId = z.string().regex(/^[a-z][a-z0-9-]{0,63}$/);
export type ActionId = z.infer<typeof ActionId>;

/** One thing the assessor can do: a palette entry, a slash command and, with fields, a form. */
export const ActionSpec = z
  .strictObject({
    id: ActionId,
    title: label,
    /** What it does, in one plain sentence, shown beside its tab and in the palette (#258). */
    description: label.optional(),
    /** The palette's section, such as "Evidence" or "Outputs". */
    group: label,
    /** `/name` in the terminal app's input box; left out for an action reached only from the palette. */
    slash: z
      .string()
      .regex(/^[a-z][a-z0-9-]{0,63}$/)
      .optional(),
    /** Extra words the palette's fuzzy match reads, such as the CLI command (`aa rfi add`). */
    keywords: label.optional(),
    fields: z.array(FieldSpec).max(FIELDS_MAX).readonly(),
    /** The field that the words after `/name` fill, such as the query of `/search`. */
    restField: FieldName.optional(),
    /** The shortcut shown beside it, such as "Ctrl-O". */
    shortcut: z.string().max(40).optional(),
  })
  .readonly();
export type ActionSpec = z.infer<typeof ActionSpec>;

/**
 * What a job may run beside in the desktop app (#302):
 *
 * - `background`: long work (ingest, map, gaps, an index rebuild), one at a time.
 * - `beside`: reading, asking, deciding and noting, beside background work and each other.
 * - `alone`: work that changes what the rest relies on, or needs the engagement still (settings,
 *   an export, a seal, an unlock).
 */
export const JobLane = z.enum(["background", "beside", "alone"]);
export type JobLane = z.infer<typeof JobLane>;

/** Jobs that share a `turn` never run together, such as two questions of one conversation. */
export const GuiJob = z.strictObject({ lane: JobLane, turn: ActionId.optional() }).readonly();
export type GuiJob = z.infer<typeof GuiJob>;

/** An action as the desktop sidecar lists it: what it needs, what it runs beside, if it can stop. */
export const GuiActionSpec = z
  .strictObject({
    ...ActionSpec.unwrap().shape,
    /** `alone` when not said. */
    lane: JobLane.optional(),
    /** Its own id when not said. */
    turn: ActionId.optional(),
    /** The switch that makes it background work when on. */
    backgroundIf: FieldName.optional(),
    /** False when the action needs no engagement open (doctor, controls list). */
    engagement: z.boolean(),
    /** True when Stop ends it after the step in hand (ingest). */
    cancellable: z.boolean(),
  })
  .readonly();
export type GuiActionSpec = z.infer<typeof GuiActionSpec>;

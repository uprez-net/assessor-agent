import { rm } from "node:fs/promises";
import { join } from "node:path";
import type { AuditLog } from "@aa/audit";
import type { IsmSource } from "@aa/controls";
import {
  type AssessmentDegree,
  aaError,
  type ClockPort,
  type DocumentsReviewedRow,
  type ExportName,
  type ExportReport,
  err,
  type JustificationRow,
  ok,
  type RedactionScreen,
  type Result,
} from "@aa/core";
import type { EngagementStore } from "@aa/store";
import { type DecidedControls, loadDecidedControls } from "#src/decided.ts";
import { makeNewFolder, writeNewFile } from "#src/files.ts";
import { withHouseStyle } from "#src/house-style.ts";
import { controlsMatrixCsv, controlsMatrixXlsx } from "#src/matrix.ts";
import { screenExportedText, unjustifiedControls } from "#src/redaction.ts";
import { reportDraft } from "#src/report.ts";
import { reportDocx } from "#src/report-docx.ts";
import { reportMarkdown } from "#src/report-markdown.ts";

/**
 * `aa export` (P6-T1, P6-T2; FR-32, FR-33, FR-47, FR-49; BUILD-SPEC, Runtime rules): builds the
 * controls matrix and the report draft from the assessors' decisions, justifications worded in
 * the firm's house style and screened by the redaction check, and stores them encrypted in the
 * engagement's `exports/`, recorded as `export.stored`; with `--out`, then writes every stored
 * export in clear into a new folder the assessor names, recorded as `export.written`. Nothing a
 * human did not decide is exported (principle P4): with any control in scope still undecided, the
 * export is refused unless `partial` asks for the decided rows alone, and those rows never show
 * the undecided controls.
 */

export interface ExportInput {
  readonly store: EngagementStore;
  readonly log: AuditLog;
  readonly source: IsmSource;
  readonly clock: ClockPort;
  /** Export the decided rows even though some controls in scope have no decision yet. */
  readonly partial: boolean;
  /** A new folder for the files in clear; its parent must exist. Without it, nothing leaves. */
  readonly out?: string | undefined;
  /** The report's documents-reviewed appendix: the FR-49 rule's rows. */
  readonly documentsReviewed: readonly DocumentsReviewedRow[];
  /** The firm's house-style wording of justifications: the FR-47 rule's rows, if it ran. */
  readonly justifications: readonly JustificationRow[];
  /** The redaction check, run on every piece of free text before it is written (FR-49). */
  readonly screen: RedactionScreen;
  /** The assessment's degree, for the report draft's methodology (#225); unset, it asks. */
  readonly degree?: AssessmentDegree | undefined;
}

const NOTHING_DECIDED = aaError(
  "USER_CONFLICT",
  "No control in scope has an assessor decision yet: review the proposals first (aa review)",
);
const undecided = (count: number) =>
  aaError(
    "USER_CONFLICT",
    `Controls in scope with no assessor decision: ${count}. Review them first (aa review), or pass --partial to export only the decided controls`,
  );

/** Every deliverable of `decided`, by name: the matrix in XLSX and CSV, the report draft. */
async function deliverables(
  decided: DecidedControls,
  input: ExportInput,
): Promise<Result<[ExportName, Uint8Array][]>> {
  const at = input.clock.now();
  const xlsx = await controlsMatrixXlsx(decided, at);
  if (!xlsx.ok) return xlsx;
  const draft = reportDraft({
    decided,
    documentsReviewed: input.documentsReviewed,
    at: at.toString(),
    degree: input.degree,
  });
  const docx = await reportDocx(draft);
  if (!docx.ok) return docx;
  return ok([
    ["controls-matrix.csv", controlsMatrixCsv(decided)],
    ["controls-matrix.xlsx", xlsx.value],
    ["report-draft.docx", docx.value],
    ["report-draft.md", new TextEncoder().encode(reportMarkdown(draft))],
  ]);
}

/** Builds the deliverables and stores them encrypted; the report, before any `--out`. */
async function storeDeliverables(input: ExportInput): Promise<Result<ExportReport>> {
  const { store } = input;
  const loaded = await loadDecidedControls(store, input.source);
  if (!loaded.ok) return loaded;
  const decided = withHouseStyle(loaded.value, input.justifications);
  const { rows, label } = decided;
  const pending = decided.undecided.length;
  if (rows.length === 0) return err(NOTHING_DECIDED);
  if (pending > 0 && !input.partial) return err(undecided(pending));
  const redactions = screenExportedText(decided, input.screen);
  if (!redactions.ok) return redactions;
  const files = await deliverables(decided, input);
  if (!files.ok) return files;
  for (const [name, bytes] of files.value) {
    const stored = await store.writeExport(name, bytes);
    if (!stored.ok) return stored;
  }
  const names = files.value.map(([name]) => name);
  const audited = await input.log.append("assessor", {
    action: "export.stored",
    payload: {
      files: names,
      rows: rows.length,
      undecided: pending,
      label,
      ...(input.degree === undefined ? {} : { degree: input.degree }),
    },
  });
  if (!audited.ok) return audited;
  return ok({
    engagementId: store.engagementId,
    ismVersion: decided.ismVersion,
    label,
    rows: rows.length,
    undecided: pending,
    partial: pending > 0,
    files: names,
    written: false,
    redactions: redactions.value,
    unjustified: unjustifiedControls(decided),
    ...(input.degree === undefined ? {} : { degree: input.degree }),
  });
}

/**
 * Writes every stored export, decrypted, into `out`, made new, and records `export.written`. If
 * anything fails, the folder is removed again, so no copy in clear is left unaudited.
 */
export async function writeStoredExports(
  store: EngagementStore,
  log: AuditLog,
  out: string,
): Promise<Result<ExportName[]>> {
  const stored = await store.readExports();
  if (!stored.ok) return stored;
  const made = await makeNewFolder(out);
  if (!made.ok) return made;
  const written = await (async (): Promise<Result<ExportName[]>> => {
    for (const { name, bytes } of stored.value) {
      const one = await writeNewFile(join(out, name), bytes);
      if (!one.ok) return one;
    }
    const files = stored.value.map(({ name }) => name);
    if (files.length === 0) return ok(files);
    const audited = await log.append("assessor", { action: "export.written", payload: { files } });
    return audited.ok ? ok(files) : audited;
  })();
  if (!written.ok) await rm(out, { recursive: true, force: true }).catch(() => undefined);
  return written;
}

/** `aa export [--partial] [--out <folder>]`: stores the deliverables, then writes them if asked. */
export async function exportEngagement(input: ExportInput): Promise<Result<ExportReport>> {
  const report = await storeDeliverables(input);
  if (!report.ok || input.out === undefined) return report;
  const written = await writeStoredExports(input.store, input.log, input.out);
  return written.ok ? ok({ ...report.value, written: true }) : written;
}

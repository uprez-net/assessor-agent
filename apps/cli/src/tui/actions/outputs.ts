import { AssessmentDegree } from "@aa/core";
import { renderAuditVerifyText } from "#src/audit/render.ts";
import {
  renderAuditExportText,
  renderSealText,
  renderSealVerifyText,
} from "#src/audit/seal-render.ts";
import { exportTrail, verifyTrail } from "#src/commands/audit.ts";
import { exportMatrix, renderExportText } from "#src/commands/export.ts";
import { sealPack, verifyPack } from "#src/commands/seal.ts";
import { parsePublicKey } from "#src/engagement/pin.ts";
import {
  flagOf,
  optionalText,
  report,
  showError,
  type TuiAction,
  textOf,
} from "#src/tui/action.ts";
import { opened } from "#src/tui/actions/opened.ts";
import { outField } from "#src/tui/fields.ts";

const GROUP = "Outputs";

const keyField = {
  kind: "text",
  name: "publicKey",
  label: "Audit public key",
  hint: "base64; default: the key pinned in the OS keychain",
} as const;

const exportAction: TuiAction = {
  id: "export",
  title: "Export the controls matrix and report draft",
  group: GROUP,
  slash: "export",
  keywords: "aa export matrix report xlsx docx",
  fields: [
    {
      kind: "toggle",
      name: "partial",
      label: "Export the decided controls though some are undecided",
      hint: "otherwise every control in scope must be decided first",
    },
    {
      kind: "select",
      name: "degree",
      label: "Assessment degree",
      choices: [
        { value: "", label: "Not given" },
        ...AssessmentDegree.options.map((value) => ({ value, label: value })),
      ],
      initial: "",
      hint: "one for the whole assessment; the report draft states it",
    },
    outField("Also write in clear to", "a new folder; leave empty to keep them encrypted only"),
  ],
  async run(context, values) {
    context.work.stage("Building the matrix and the report draft from your decisions");
    const degree = AssessmentDegree.safeParse(values.degree);
    const result = await exportMatrix(opened(context), context.deps, {
      partial: flagOf(values, "partial"),
      out: optionalText(values, "out"),
      degree: degree.success ? degree.data : undefined,
    });
    report(context, "Export", result, renderExportText);
  },
};

const sealCreate: TuiAction = {
  id: "seal",
  title: "Seal the engagement into a signed pack",
  group: GROUP,
  slash: "seal",
  keywords: "aa seal create pack signed",
  restField: "out",
  fields: [outField("New folder for the pack", "its parent must exist", true)],
  async run(context, values) {
    context.work.stage("Checking every evidence copy, then writing the signed pack");
    const result = await sealPack(opened(context), context.deps.clock, textOf(values, "out"));
    report(context, "Seal", result, renderSealText);
  },
};

const sealVerify: TuiAction = {
  id: "seal-verify",
  lane: "beside",
  title: "Check a sealed pack offline",
  group: GROUP,
  slash: "seal-verify",
  keywords: "aa seal verify pack check",
  engagement: false,
  restField: "folder",
  fields: [
    {
      kind: "text",
      name: "folder",
      label: "The pack's folder",
      required: true,
      hint: "the folder Seal made",
    },
    keyField,
  ],
  async run(context, values) {
    const key = parsePublicKey(optionalText(values, "publicKey"));
    if (!key.ok) return showError(context, "Pack check", key.error);
    const result = await verifyPack(textOf(values, "folder"), key.value, context.deps.keyStore);
    report(context, "Pack check", result, renderSealVerifyText);
  },
};

const auditVerify: TuiAction = {
  id: "audit-verify",
  title: "Check the audit log",
  group: GROUP,
  slash: "audit",
  keywords: "aa audit verify chain seal tamper",
  fields: [keyField],
  async run(context, values) {
    const key = parsePublicKey(optionalText(values, "publicKey"));
    if (!key.ok) return showError(context, "Audit log", key.error);
    context.work.stage("Checking the hash chain and the signed head");
    const id = opened(context).manifest.id;
    const result = await verifyTrail(context.dataRoot, id, key.value, context.deps.keyStore);
    report(context, "Audit log", result, renderAuditVerifyText);
  },
};

const auditExport: TuiAction = {
  id: "audit-export",
  title: "Export the audit trail",
  group: GROUP,
  slash: "audit-export",
  keywords: "aa audit export trail jsonl",
  restField: "out",
  fields: [outField("New file for the trail", "its folder must exist", true)],
  async run(context, values) {
    const result = await exportTrail(opened(context), textOf(values, "out"));
    report(context, "Audit trail", result, renderAuditExportText);
  },
};

export const OUTPUT_ACTIONS: readonly TuiAction[] = [
  exportAction,
  sealCreate,
  sealVerify,
  auditVerify,
  auditExport,
];

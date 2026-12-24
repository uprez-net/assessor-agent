import type { DoctorCheckName, ModelName } from "@aa/core";
import { renderDoctorText } from "#src/doctor/render.ts";
import type { DoctorCheck, DoctorReport } from "#src/doctor/report.ts";
import type { ServerCheck } from "#src/setup/checks.ts";

/** What `aa setup` found and what to run next; it stores nothing (decision 0009). */
export interface SetupReport {
  readonly version: string;
  /** The folder `aa` runs from. */
  readonly installedAt: string;
  readonly server: ServerCheck;
  readonly chatModel: ModelName | null;
  readonly embeddingsModel: ModelName | null;
  readonly keychain: DoctorCheck;
  readonly doctor: DoctorReport;
  /** The commands that record the choices for an engagement, in order. */
  readonly next: readonly string[];
}

/** Where a failed doctor check is explained, in the guides the bundle ships. */
export const CHECK_GUIDES: Readonly<Record<DoctorCheckName, string>> = {
  bundle: "INSTALLERS.md, Check the file; reinstall from a fresh download",
  keychain: "INSTALL.md, 4. Verify the install",
  sqlite: "INSTALL.md, 4. Verify the install",
  permissions: "INSTALL.md, 4. Verify the install (aa doctor --fix-permissions)",
  sandbox: "INSTALL.md, 4. Verify the install",
  ocr: "INSTALL.md, 4. Verify the install",
  endpoint: "MODEL-SETUP.md and PROVIDERS.md",
};

/** One line per failed check of the report, with where it is explained. */
export const failureGuides = (report: DoctorReport): string[] =>
  report.checks
    .filter((check) => check.status === "failed")
    .map((check) => `${check.name} failed: see ${CHECK_GUIDES[check.name]}`);

/**
 * The commands that record the choices: `aa init` with the local server (or, for a hosted
 * provider, with `--allow-hosted`, which `aa init` refuses unless the engagement is NC), then
 * `aa model set` for each model chosen. Setup itself writes no setting.
 */
export function nextCommands(
  server: ServerCheck,
  chatModel: ModelName | null,
  embeddingsModel: ModelName | null,
): string[] {
  if (server.hosted) {
    return [
      [
        `aa init --provider ${server.provider} --allow-hosted --key-env <VARIABLE>`,
        chatModel === null ? "" : ` --model ${chatModel}`,
      ].join(""),
      "aa",
    ];
  }
  const set = (role: "chat" | "embeddings", model: ModelName) =>
    `aa model set --engagement <id> --role ${role} --provider ${server.provider} --base-url ${server.endpoint} --model ${model}`;
  return [
    `aa init --endpoint ${server.endpoint}`,
    ...(chatModel === null ? [] : [set("chat", chatModel)]),
    ...(embeddingsModel === null ? [] : [set("embeddings", embeddingsModel)]),
    "aa",
  ];
}

/** What may leave the machine, as setup says it at the command line and in the terminal app. */
export const PRIVACY_NOTE =
  "Nothing leaves this machine except calls to the model server you choose and, only when you run aa update or turn on the check at start (AA_UPDATE_CHECK=1), a question to GitHub about newer versions. There is no telemetry.";

/** `aa setup`'s text: the server, the models, the keychain, the doctor's report and what next. */
export function renderSetupText(report: SetupReport): string {
  const { server } = report;
  const lines = [
    `aa setup ${report.version}: installed in ${report.installedAt}`,
    PRIVACY_NOTE,
    `model server: ${server.provider} at ${server.endpoint}: ${server.status} (${server.detail})`,
    `chat model: ${report.chatModel ?? "not chosen"}`,
    `embeddings model: ${report.embeddingsModel ?? "not chosen"}`,
    `keychain: ${report.keychain.status} (${report.keychain.detail})`,
    "",
    renderDoctorText(report.doctor, false).trimEnd(),
    ...failureGuides(report.doctor),
    "",
    "Next:",
    ...report.next.map((command) => `  ${command}`),
    "",
  ];
  return lines.join("\n");
}

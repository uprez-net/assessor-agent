import type { DestroyReport, InitReport, LockReport, UnlockMethod, UnlockReport } from "@aa/core";

const row = (label: string, value: string): string => `  ${label.padEnd(12)}${value}\n`;

const SECRET_NAME: Record<UnlockMethod, string> = {
  keychain: "the OS keychain",
  passphrase: "the passphrase",
  recovery: "the recovery code",
};

/** `aa init`: what was made, the key to record, and the recovery code, shown this once. */
export function renderInitText(report: InitReport): string {
  const lines = [
    `Engagement ${report.engagementId} created.\n`,
    row("folder", report.path),
    row(
      "keychain",
      report.keychain ? "yes" : "no OS keychain here: the passphrase is needed at each unlock",
    ),
    row("audit key", report.auditPublicKey),
    row("fingerprint", report.auditKeyFingerprint),
    report.auditKeyPinned
      ? "  The audit key is pinned in this keychain for aa audit verify. Keep a copy elsewhere too.\n"
      : "  Keep a copy of the audit key elsewhere: aa audit verify --public-key <key> checks the log against it.\n",
  ];
  if (report.recoveryCode !== null) {
    lines.push(
      "\nRecovery code. It is shown only now: write it down and keep it offline, apart from this device.\n",
      `  ${report.recoveryCode}\n`,
    );
  }
  return lines.join("");
}

/** `aa unlock`: which secret opened it, and that the session is over. */
export function renderUnlockText(report: UnlockReport): string {
  const lines = [
    `Engagement ${report.engagementId} unlocked with ${SECRET_NAME[report.via]}; its audit log and seal check out (${report.auditEntries} entries).\n`,
  ];
  if (report.keychainError !== null) {
    lines.push(row("note", `the keychain did not unlock it: ${report.keychainError.message}`));
  }
  lines.push("Locked again: aa keeps no keys once a command ends.\n");
  return lines.join("");
}

/** `aa lock`. */
export const renderLockText = (report: LockReport): string =>
  `Engagement ${report.engagementId} is locked: no aa process holds its keys once its command ends.\n`;

/** What is left to do about the connectors' keys: removing one here does not end its access. */
function connectorKeyLines(report: DestroyReport): string[] {
  const lines: string[] = [];
  if (report.connectorKeysRemoved.length > 0) {
    lines.push(
      `  Removed from the keychain: the keys for ${report.connectorKeysRemoved.join(", ")}. Each still\n`,
      "  works until it is revoked at its provider: revoke it there too.\n",
    );
  }
  if (report.connectorsUnsure) {
    lines.push(
      "  aa could not tell whether every connector's key is gone. If you connected a provider, such\n",
      "  as GitHub, revoke its key there and remove any that is left in the OS keychain.\n",
    );
  }
  return lines;
}

/**
 * `aa destroy`: what was erased, and what it cannot reach. The wraps of the data key lived in
 * `engagement.toml`, so a copy of that file elsewhere still opens copies of the data.
 */
export const renderDestroyText = (report: DestroyReport): string =>
  [
    `Engagement ${report.record.engagementId} destroyed on this device: its keys were erased, then its files.\n`,
    row("record", report.recordPath),
    row("audit log", `${report.record.auditStatus}, ${report.record.auditEntries} entries`),
    "  Copies of engagement.toml in backups, snapshots or sync folders, or left on an SSD, can\n",
    "  still open copies of its data with the passphrase or the recovery code: remove those too.\n",
    ...connectorKeyLines(report),
  ].join("");

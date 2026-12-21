import { ActionScreen } from "#src/screens/ActionScreen.tsx";

/**
 * Outputs (P14-T14): export the controls matrix and report drafts, seal the engagement into a
 * signed pack, check a sealed pack offline, and check or export the audit trail. Each runs the
 * CLI's own code, writes only to the folder or file the assessor chose, and says when what it
 * writes is in clear.
 */
export function OutputsScreen() {
  return (
    <ActionScreen
      label="Outputs"
      choices={[
        {
          id: "export",
          label: "Export",
          icon: "export",
          intro:
            "Writes the controls matrix (XLSX) and the report drafts (DOCX and Markdown) to a new folder, whose parent must exist. Only decided controls are exported. The files are in clear: keep them as the engagement's classification requires.",
        },
        {
          id: "seal",
          label: "Seal",
          icon: "seal",
          intro:
            "Seals the engagement into a signed pack in a new folder, for hand-over and later checking.",
        },
        {
          id: "seal-verify",
          label: "Check a pack",
          icon: "verify",
          intro:
            "Checks a sealed pack offline: verified with the audit public key, consistent without one, or failed, with each file's check.",
        },
        {
          id: "audit-verify",
          label: "Check the audit log",
          icon: "audit",
          intro:
            "Checks the hash chain and the signed head of the audit log, with the public key if you give it.",
        },
        {
          id: "audit-export",
          label: "Export the audit trail",
          icon: "document",
          intro:
            "Writes the audit trail as JSON Lines to a new file. It is decrypted: keep it as the engagement's classification requires.",
        },
      ]}
    />
  );
}

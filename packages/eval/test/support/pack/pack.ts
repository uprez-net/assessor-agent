/**
 * Every file of the evaluation pack, sorted by path. Seeded on purpose: two files are exact
 * copies of others (FR-40 duplicates).
 */
import { CONFIG_FILES } from "./configs.ts";
import { copyOf, documentFile, type PackFile, textFile, zipFile } from "./formats.ts";
import { MAIL_FILES } from "./mail.ts";
import { BANNER, PEOPLE } from "./org.ts";
import { PLANS_AND_STANDARDS } from "./plans.ts";
import { ACCESS_CONTROL_POLICY, POLICIES } from "./policies.ts";
import { PROCEDURE_SPECS, procedurePath } from "./procedures.ts";
import { RECORD_FILES } from "./records.ts";
import { SCAN_FILES } from "./scans.ts";
import { SHEET_FILES } from "./sheets.ts";
import { STRUCTURED_FILES } from "./structured.ts";
import { THREAD_FILES } from "./threads.ts";
import { TICKET_FILES } from "./tickets.ts";

const DOCUMENT_FILES = [...POLICIES, ...PLANS_AND_STANDARDS, ...PROCEDURE_SPECS].map(documentFile);

const byPath = (path: string): PackFile => {
  const file = DOCUMENT_FILES.find((f) => f.label.path === path);
  if (file === undefined) throw new Error(`no document at ${path}`);
  return file;
};

/** Copies a client uploaded twice under another name. */
export const DUPLICATES: readonly (readonly [string, string])[] = [
  [ACCESS_CONTROL_POLICY.path, "policies/archive/access-control-policy-copy.docx"],
  [procedurePath("patch-deployment"), "procedures/patch-deployment-final.md"],
];

const inner = (name: string, lines: readonly string[]) =>
  textFile({ path: name, kind: "config", title: name }, [BANNER, ...lines]);

const ARCHIVE = zipFile(
  {
    path: "archives/client-upload-2026-10.zip",
    kind: "archive",
    title: "Client upload of October 2026",
  },
  [
    [
      "network-notes.txt",
      inner("network-notes.txt", [
        "Network notes for the assessors.",
        "Web servers sit in the DMZ; application and database servers sit in separate internal zones.",
        "Administration traffic comes only from the jump hosts.",
      ]),
    ],
    [
      "dr-exercise-notes.md",
      inner("dr-exercise-notes.md", [
        "# Disaster recovery exercise notes",
        `Led by ${PEOPLE.opsManager.name}. The case database was restored at the second site.`,
      ]),
    ],
    [
      "supplier-assurance-letter.txt",
      inner("supplier-assurance-letter.txt", [
        "Case Vendor confirms that its support staff access customer systems only through the customer's jump hosts.",
      ]),
    ],
  ],
);

export const PACK_FILES: readonly PackFile[] = [
  ...DOCUMENT_FILES,
  ...DUPLICATES.map(([original, copy]) => copyOf(byPath(original), copy)),
  ...CONFIG_FILES,
  ...TICKET_FILES,
  ...MAIL_FILES,
  ...THREAD_FILES,
  ...STRUCTURED_FILES,
  ...RECORD_FILES,
  ...SHEET_FILES,
  ...SCAN_FILES,
  ARCHIVE,
].sort((a, b) => (a.label.path < b.label.path ? -1 : 1));

/** The pack file at `path`; a missing one is a bug in the labels. */
export function packFile(path: string): PackFile {
  const file = PACK_FILES.find((f) => f.label.path === path);
  if (file === undefined) throw new Error(`no pack file at ${path}`);
  return file;
}
